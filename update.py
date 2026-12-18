"""Build an offline RTOFS forecast cycle. Requires NumPy and netCDF4."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

import netCDF4 as nc
import numpy as np

WEB = Path(__file__).resolve().parent / 'web'
BASE = 'https://nomads.ncep.noaa.gov/pub/data/nccf/com/rtofs/prod/'
WIDTH, HEIGHT = 1440, 720
MISSING = -32768
MIN_CELLS = 400_000
# name, storage multiplier, accepted physical interval
VARIABLES = (
    ('u_velocity', 1000, -10, 10),
    ('v_velocity', 1000, -10, 10),
    ('sst', 100, -50, 50),
    ('sss', 100, 0, 50),
)


def forecast_url(cycle, hour):
    return f'{BASE}rtofs.{cycle:%Y%m%d}/rtofs_glo_2ds_f{hour:03d}_prog.nc'


def grid_indices(lon, lat):
    """Map valid grid coordinates into the NW-first grid, including wrapped longitudes."""
    lon = np.ma.filled(lon, np.nan)
    lat = np.ma.filled(lat, np.nan)
    valid = np.isfinite(lon) & np.isfinite(lat) & (np.abs(lat) <= 90)
    indices = np.full(lon.shape, -1, dtype=np.int32)
    x = np.floor(lon[valid] * 4 + 720).astype(np.int32) % WIDTH
    y = np.floor(360 - lat[valid] * 4).astype(np.int32).clip(0, HEIGHT - 1)
    indices[valid] = WIDTH * y + x
    return indices


def aggregate(dataset):
    """Bin the four fields independently, reading only a strip of the input at a time."""
    shape = dataset['Longitude'].shape
    if len(shape) != 2 or shape != dataset['Latitude'].shape:
        raise ValueError('经纬度网格不一致')
    variables = [spec for spec in VARIABLES if spec[0] != 'sss' or 'sss' in dataset.variables]
    for name, *_ in variables:
        dims = dataset[name].shape
        if dims[-2:] != shape or any(n != 1 for n in dims[:-2]):
            raise ValueError(f'{name} 应只包含一个时次、一个表层网格')
    cells = WIDTH * HEIGHT
    counts = np.zeros((len(variables), cells), dtype=np.int32)
    sums = np.zeros((len(variables), cells), dtype=np.float64)
    for start in range(0, shape[0], 512):
        rows = slice(start, start + 512)
        indices = grid_indices(dataset['Longitude'][rows], dataset['Latitude'][rows])
        for j, (name, _, low, high) in enumerate(variables):
            values = np.ma.filled(dataset[name][..., rows, :], np.nan).reshape(indices.shape)
            valid = (indices >= 0) & np.isfinite(values) & (values >= low) & (values < high)
            bins = indices[valid]
            counts[j] += np.bincount(bins, minlength=cells)
            sums[j] += np.bincount(bins, weights=values[valid], minlength=cells)
    result = np.full((cells, len(variables)), MISSING, dtype='<i2')
    for j, (name, scale, *_rest) in enumerate(variables):
        good = counts[j] > 0
        if good.sum() < MIN_CELLS:
            raise ValueError(f'{name} 有效格数不足，文件可能不完整')
        result[good, j] = np.rint(sums[j, good] / counts[j, good] * scale)
    if np.count_nonzero((counts[0] > 0) & (counts[1] > 0)) < MIN_CELLS:
        raise ValueError('有效速度向量不足')
    return result


def store_grid(directory, web, name, array):
    payload = array.tobytes()
    digest = hashlib.sha256(payload).hexdigest()
    # Leave a previously published, different file intact until meta.json switches.
    if (web / name).exists() and hashlib.sha256((web / name).read_bytes()).hexdigest() != digest:
        name = f'{Path(name).stem}-{digest[:12]}.bin'
    (directory / name).write_bytes(payload)
    return name, digest


def convert(path, hour, directory, web, expected_cycle=None):
    with nc.Dataset(path) as dataset:
        times = dataset['MT']
        if times.size != 1:
            raise ValueError('文件应只含一个预报时刻')
        stamp = nc.num2date(times[0], times.units)
        valid = dt.datetime(stamp.year, stamp.month, stamp.day, stamp.hour, stamp.minute, stamp.second)
        origin = valid - dt.timedelta(hours=hour)
        if origin.time() != dt.time() or (expected_cycle and origin.date() != expected_cycle):
            raise ValueError(f'{path.name} 的有效时间与起报日期或预报时效不符')
        data = aggregate(dataset)
    stem = valid.strftime('%Y%m%d-%H')
    filename, digest = store_grid(directory, web, stem + '.bin', data[:, :3])
    frame = dict(file=filename, sha256=digest, hour=hour, url=forecast_url(origin, hour),
                 time=valid.strftime('%Y-%m-%d %H:%M UTC'))
    if data.shape[1] == 4:
        frame['salt'], frame['saltSha256'] = store_grid(directory, web, stem + '.sss.bin', data[:, 3])
    return origin.date(), frame


def publish(files, web=WEB, expected_cycle=None):
    """Validate the entire cycle in staging. Publish the manifest last."""
    files = list(files)
    if not files or len({h for h, _ in files}) != len(files):
        raise ValueError('需要至少一个文件，各预报时效不可重复')
    frames = []
    with tempfile.TemporaryDirectory(dir=web.parent) as tmp:
        staging = Path(tmp)
        for hour, source in sorted(files):
            if not 0 <= hour <= 999:
                raise ValueError('预报时效超出范围')
            path = source() if callable(source) else Path(source)
            expected_cycle, frame = convert(path, hour, staging, web, expected_cycle)
            frames.append(frame)
        default = next((f for f in frames if f['hour'] == 12), frames[0])
        # Keep the original single-frame fields for earlier Atlas clients.
        meta = {k: default[k] for k in ('file', 'time', 'url')}
        meta.update(cycle=f'{expected_cycle:%Y-%m-%d} 00:00 UTC', frames=frames)
        manifest = staging / 'meta.json'
        manifest.write_text(json.dumps(meta, indent=2) + '\n', encoding='utf-8')
        for item in staging.glob('*.bin'):
            target = web / item.name
            if not target.exists() or item.read_bytes() != target.read_bytes():
                item.replace(target)
        manifest.replace(web / 'meta.json')
    return meta


def download(day, hour, path):
    url = forecast_url(day, hour)
    print(f'下载 {url}', flush=True)
    subprocess.run(['curl', '--http1.1', '-fSL', '--connect-timeout', '25', '--max-time', '1800',
                    '--retry', '2', '--retry-delay', '5', url, '-o', str(path)], check=True)
    return path


def infer_hour(path):
    match = re.search(r'_f(\d{3})_prog\.nc$', path.name)
    return int(match[1]) if match else 12


def parse_hours(text):
    try:
        hours = [int(s) for s in text.split(',')]
    except ValueError as exc:
        raise argparse.ArgumentTypeError('请用英文逗号分隔小时数') from exc
    if len(set(hours)) != len(hours) or not all(0 <= n <= 999 for n in hours):
        raise argparse.ArgumentTypeError('时效应为 0 到 999 的不重复整数')
    return hours


def main():
    parser = argparse.ArgumentParser(description='更新海流图谱的离线预报。默认下载最新可用的 F012。')
    parser.add_argument('files', nargs='*', type=Path, help='本地 NetCDF 文件，自动从 _f012_prog.nc 等文件名识别时效，默认 12')
    parser.add_argument('--hours', type=parse_hours, help='例如 0,12,24,36,48；本地文件按对应顺序提供')
    parser.add_argument('--cycle', type=lambda s: dt.datetime.strptime(s, '%Y%m%d').date(), help='起报日期 YYYYMMDD')
    args = parser.parse_args()
    if args.files and args.hours and len(args.files) != len(args.hours):
        parser.error('时效数量应与本地文件数相等')
    try:
        if args.files:
            hours = args.hours or [infer_hour(p) for p in args.files]
            meta = publish(zip(hours, args.files), expected_cycle=args.cycle)
        else:
            today = dt.datetime.now(dt.timezone.utc).date()
            days = [args.cycle] if args.cycle else [today - dt.timedelta(days=i) for i in range(3)]
            with tempfile.TemporaryDirectory() as tmp:
                for day in days:
                    try:
                        sources = [(h, lambda h=h: download(day, h, Path(tmp) / 'forecast.nc'))
                                   for h in (args.hours or [12])]
                        meta = publish(sources, expected_cycle=day)
                        break
                    except (subprocess.CalledProcessError, ValueError, RuntimeError, KeyError, OSError) as error:
                        print(f'{day} 更新失败，{error}')
                else:
                    parser.exit(1, '未取得完整预报，保留原快照。\n')
    except (ValueError, RuntimeError, KeyError, OSError) as error:
        parser.exit(1, f'预报转换失败，保留原快照。{error}\n')
    print(f"已更新 {len(meta['frames'])} 个时次，默认显示 {meta['time']}。")


if __name__ == '__main__':
    main()
