import { render } from 'solid-js/web'
import App from './App.jsx'
import './styles/app.css'
import { browserLocale, setLocale } from './lib/locale.js'
import { watchInstall } from './lib/install.js'

// Dates, times and numbers are shown the way the browser's language writes them.
setLocale(browserLocale())

// Before anything is drawn: the browser can say the app is installable as soon as
// the page has loaded, and a word nobody was listening for isn't said again.
watchInstall()

render(() => <App />, document.getElementById('root'))
