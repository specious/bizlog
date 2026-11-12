import { render } from 'solid-js/web'
import App from './App.jsx'
import './styles/app.css'
import { browserLocale, setLocale } from './lib/locale.js'

// Dates, times and numbers are shown the way the browser's language writes them.
setLocale(browserLocale())

render(() => <App />, document.getElementById('root'))
