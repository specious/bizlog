import { createSignal, Show } from 'solid-js'
import Sheet from './Sheet.jsx'
import ModulePicker from './ModulePicker.jsx'
import { enabledModules, normalizeModules } from '../lib/modules.js'
import { showToast, updateBusiness } from '../lib/store.js'

//
// Changes what a business tracks. Turning something off only hides it: nothing in
// the Sheet or Drive is touched, entries already logged still show in the Ledger
// and the Summary, and turning it back on brings it straight back.
//
export default function ModulesSheet(props) {
  const initial = enabledModules(props.business)
  const [value, setValue] = createSignal(initial)
  const changed = () => value().join() !== initial.join()

  function save() {
    const modules = normalizeModules(value())
    if (!modules || !changed()) return
    try {
      updateBusiness(props.business.id, { modules })
      showToast('Updated what this business tracks')
      props.onClose()
    } catch (err) {
      showToast(`Couldn’t save: ${err.message}`, 'error')
    }
  }

  return (
    <Sheet title={`What ${props.business.name} tracks`} dirty={changed()} onClose={props.onClose}>
      <ModulePicker value={value()} onChange={setValue} legend="Turn on what you use" />
      <p class="hint">
        Turning something off only hides it. Nothing in your Sheet or Drive is changed or deleted,
        and what you’ve already logged still shows in the Ledger and the Summary.
      </p>
      <Show when={value().length === 0}>
        <p class="field-error" role="alert">
          Keep at least one on.
        </p>
      </Show>
      <button
        class="btn btn-primary btn-block"
        type="button"
        disabled={value().length === 0 || !changed()}
        onClick={save}
      >
        Save
      </button>
    </Sheet>
  )
}
