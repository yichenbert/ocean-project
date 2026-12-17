"""Refresh the local forecast. Requires numpy and netCDF4."""
import sys, subprocess, tempfile, datetime as dt, json
from pathlib import Path
import netCDF4 as nc
import numpy as np

root=Path(__file__).resolve().parent/'web'
base='https://nomads.ncep.noaa.gov/pub/data/nccf/com/rtofs/prod/'
def convert(path):
    with nc.Dataset(path) as d:
        time=nc.num2date(d['MT'][0], d['MT'].units)
        date=time.strftime('%Y%m%d')
        url=base+f'rtofs.{date}/rtofs_glo_2ds_f012_prog.nc'
        x=np.floor(d['Longitude'][:].data*4+720).astype('i4')%1440
        y=np.floor(360-d['Latitude'][:].data*4).astype('i4').clip(0,719)
        index=(1440*y+x).ravel()
        result=np.full((720*1440,3),-32768,dtype='<i2')
        for j,k in enumerate(['u_velocity','v_velocity','sst']):
            a=d[k][:].filled(np.nan).ravel()
            ok=np.isfinite(a)&(np.abs(a)<(50 if j==2 else 10))
            bins=index[ok]
            count=np.bincount(bins,minlength=len(result))
            total=np.bincount(bins,weights=a[ok],minlength=len(result))
            good=count>0
            if good.sum()<400000: raise ValueError(k)
            result[good,j]=np.round(total[good]/count[good]*(100 if j==2 else 1000))
        file=f'{date}-12.bin'
        result.tofile(root/file)
        meta=dict(file=file,url=url,time=time.strftime('%Y-%m-%d  %H:%M UTC'))
        (root/'meta.tmp').write_text(json.dumps(meta))
        (root/'meta.tmp').replace(root/'meta.json')
        print(meta)
if __name__=='__main__':
    if len(sys.argv)>1: convert(sys.argv[1])
    else:
        with tempfile.TemporaryDirectory() as tmp:
            for ago in range(3):
                day=dt.datetime.now(dt.timezone.utc)-dt.timedelta(days=ago)
                url=base+day.strftime('rtofs.%Y%m%d/rtofs_glo_2ds_f012_prog.nc')
                path=Path(tmp)/'forecast.nc'
                if not subprocess.call(['curl','--http1.1','-fSL','--retry','2','--retry-all-errors',url,'-o',str(path)]):
                    convert(path)
                    break
            else: sys.exit('下载失败，保留原快照')
