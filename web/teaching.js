import { stories } from './stories.js'
import { lessons, routes } from './routes.js'
import { layers } from './field.js'
import { point, transect } from './geo.js'

const $ = id => document.getElementById(id)
const story = $('story')

export function createTeaching(view, actions) {
  function mission(title, text) {
    $('mission').hidden = !title
    if (title) {
      $('missionTitle').textContent = title
      $('missionText').textContent = text
    }
    actions.change()
  }
  $('hideMission').onclick = () => mission()

  function highlight(name) {
    mission()
    const route = routes.find(item => item[0] === name)
    view.route = route?.[0] || ''
    $('currents').value = view.route
    $('stage').classList.toggle('focused', !!route)
    $('clearRoute').hidden = !route
    $('desc').textContent = route?.[3] || ''
    actions.focus(view.route)
    actions.stop()
  }

  function startLesson(lesson) {
    if (!lesson || $(lesson.layer).hidden) return
    const a = point(...lesson.a), b = point(...lesson.b)
    const { mid } = transect(a, b)
    if (story.open) story.close()
    if ($('lab').open) $('lab').close()
    highlight('')
    actions.layer(lesson.layer)
    actions.compare(a, b)
    view.manual = false
    actions.move(mid, lesson.zoom)
    mission(lesson.title, lesson.question)
    $('map').scrollIntoView({ block: 'nearest' })
  }

  function explain(name) {
    const [question, body, task, target] = stories[name]
    $('currentName').textContent = name
    $('question').textContent = question
    $('explanation').textContent = body
    $('observation').textContent = task
    $('observe').textContent = '在地图上看' + layers[target].title
    $('observe').onclick = () => {
      story.close()
      actions.layer(target)
      mission(name + ' · 地图观察', task)
      $('map').scrollIntoView({ block: 'nearest' })
    }
    const lesson = lessons.find(item => item.routes.includes(name))
    $('related').hidden = !lesson
    $('related').onclick = () => startLesson(lesson)
    story.showModal()
    story.scrollTop = 0
  }

  function choose(name) {
    const route = routes.find(item => item[0] === name)
    if (name && !route) return
    highlight(name)
    if (route) {
      actions.move(point(route[1], route[2]), view.manual ? view.zoom : 1.36)
      explain(name)
    }
  }

  for (const lesson of lessons) {
    const btn = document.createElement('button')
    btn.dataset.lesson = lesson.id
    const metric = layers[lesson.layer]
    const icon = { heat: 'thermometer', salt: 'droplets', flow: 'waves' }[lesson.layer]
    btn.innerHTML = '<span class="row"><i data-i="' + icon + '"></i>' + metric.title +
      '<i data-i="arrow-right"></i></span><strong>' + lesson.title + '</strong><p>' + lesson.question + '</p>'
    btn.onclick = () => startLesson(lesson)
    $('examples').append(btn)
  }
  $('clearRoute').onclick = () => highlight('')
  $('currents').onchange = event => choose(event.target.value)
  $('reopen').onclick = () => view.route ? explain(view.route) : choose('黑潮')
  $('lessons').onclick = () => {
    for (const [i, button] of [...$('examples').children].entries()) button.hidden = $(lessons[i].layer).hidden
    $('lab').showModal()
    $('lab').scrollTop = 0
  }
  $('reopen').disabled = $('lessons').disabled = false

  function openLink(params) {
    const lesson = lessons.find(item => item.id === params.get('lesson'))
    if (lesson) startLesson(lesson)
    else if (params.has('story')) choose(params.get('story'))
  }

  return { choose, clear: () => highlight(''), openLink, hideMission: () => mission() }
}
