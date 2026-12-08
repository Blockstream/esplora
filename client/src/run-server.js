import run from '@cycle/rxjs-run'
import { makeHTTPDriver } from '@cycle/http'
import { makeHTMLDriver } from '@cycle/html'
import makeRouteDriver from './driver/route'
import makeSearchDriver from './driver/search'
import { Observable as O } from './rxjs'

import main from './app'
import { findDocsSection } from './views/docs'

const apiBase = (process.env.API_URL || '/api').replace(/\/+$/, '')

const LOAD_TIMEOUT = process.env.PRERENDER_TIMEOUT || 30000
    , ROUTE_TIMEOUT = 50
    , INIT_STATE_TIMEOUT = 1000

// should not be necessary following https://github.com/cyclejs/cyclejs/pull/874
const ModulesForHTML = Object.values(require('snabbdom-to-html/modules'))

export const renderStatus = state =>
  state.view == 'notFound' ? 404
  : state.view == 'docs' && state.docs && !findDocsSection(state.docs, state.docsSectionPath) ? 404
  : state.view == 'error' ? state.error.status || 400
  : 200

export default function render(pathname, args='', body, locals={}, cb) {

  let lastHtml, lastState, seenLoading=false, called=false

  let timeout = setTimeout(_ => done({ errorCode: 500 }), INIT_STATE_TIMEOUT)

  function done(data) {
    if (called) return console.error('html render result() called too many times', pathname, '\n------\ndata: ', data, '\n------\n lastState:', lastState, '\n------\n lastHtml:', lastHtml, '\n\n\n');
    called = true
    clearTimeout(timeout)
    dispose()

    cb(null, data || {
      html: locals.isHead ? '' : lastHtml
    , title: lastState.title
    , status: renderStatus(lastState)
    })
  }

  function htmlUpdate(html) {
    if (!locals.isHead) lastHtml = html
  }
  function stateUpdate(S) {
    if (!lastState) { // the first state
      clearTimeout(timeout)
      timeout = setTimeout(_ => done(), ROUTE_TIMEOUT)
    }

    lastState = S

    if (S.view == 'loading' || S.loading > 0) {
      if (!seenLoading) {
        seenLoading = true
        clearTimeout(timeout)
        timeout = setTimeout(_ => done({ errorCode: 504 }), LOAD_TIMEOUT)
      }
    }
    else if (seenLoading) done()
  }

  const historyDriver = goto$ => {
    O.from(goto$).subscribe(loc => {
      done({ redirect: loc.pathname + (loc.search ? '?'+loc.search : '') })
    })
    return O.of({ pathname, search: '?'+args, body })
  }

  const dispose = run(main, {
    DOM: makeHTMLDriver(htmlUpdate, { modules: ModulesForHTML })
  , HTTP: makeHTTPDriver()
  , route: makeRouteDriver(historyDriver)
  , storage: _ => ({ local: { getItem: key => O.of(locals[key]) } })
  , scanner: _ => O.empty()
  , search: makeSearchDriver(apiBase)
  , autocomplete: _ => O.empty()
  , state: state$ => O.from(state$).subscribe(stateUpdate)
  // unblinding is disabled with server-side rendering
  , blinding: _ => O.empty(),
  })
}
