import { createEffect, on, Show } from 'solid-js'
import Icon from './Icon.jsx'
import { activeBusiness } from '../lib/store.js'
import { catchUpWords, enabledModules } from '../lib/modules.js'
import { catchUpCount, refreshCatchUpCount } from '../lib/catch-up-store.js'

//
// The way into Catch up from the home screen. Quiet when there's nothing waiting
// (a line under the buttons for the person who has a box of old receipts), and
// a row of its own when there is: what's left to finish is the thing someone
// coming back to the app mid-way wants to see first. Only for a business that
// tracks what Catch up makes (expenses, income or mileage).
//
export default function CatchUpInvite(props) {
  const business = activeBusiness
  const available = () => {
    const modules = enabledModules(business())
    return ['expenses', 'income', 'mileage'].some((id) => modules.includes(id))
  }
  createEffect(
    on(
      () => business()?.id,
      (id) => refreshCatchUpCount(id),
    ),
  )

  return (
    <Show when={business() && available()}>
      <Show
        when={catchUpCount() > 0}
        fallback={
          <button type="button" class="text-btn catchup-link" onClick={props.onOpen}>
            {catchUpWords(enabledModules(business())).invite}
          </button>
        }
      >
        <button type="button" class="catchup-resume" onClick={props.onOpen}>
          <Icon name="ledger" />
          <span class="catchup-resume-text">
            <strong>{catchUpCount()} left to finish in Catch up</strong>
            <span>Pick up where you left off</span>
          </span>
          <Icon name="chevron-right" />
        </button>
      </Show>
    </Show>
  )
}
