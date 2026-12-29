import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { copyText } from '../copyText.js'
import { createConsoleAddress, getConsoleLists, type ConsoleList } from '../consolesApi.js'
import { messageOf } from './accountModalShared'
import { Note } from './AccountPanels'
import { HandheldApps } from './HandheldApps'

/** What to do with the address on each console. */
const HOW: Record<string, string> = {
  switch: 'Add it as a file source in your installer.',
  ps3: 'PKGi: put it in config.txt after url.',
  psvita: 'PKGj: put it in config.txt after url_games.',
  psp: 'PKGi: put it in config.txt after url_games.',
  psp_on_vita: 'PKGj: put it in config.txt after url_psp_games.',
}

/** Addresses a console reads its download list from, one password per console. */
export function ConsolesPanel(): ReactNode {
  const [lists, setLists] = useState<ConsoleList[] | null>(null)
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    getConsoleLists(controller.signal)
      .then(setLists)
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(messageOf(err, 'Could not load the console lists.'))
        }
      })
    return () => controller.abort()
  }, [])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      setPath(await createConsoleAddress(name.trim()))
      setName('')
    } catch (err) {
      setError(messageOf(err, 'Could not make an address.'))
    } finally {
      setBusy(false)
    }
  }

  if (!lists) {
    return error ? <Note tone="error">{error}</Note> : <p className="od-acct__empty">Loading…</p>
  }

  return (
    <>
      <Note tone="error">{error}</Note>
      <p className="od-acct__hint">
        A modified Switch, PS3, PS Vita or PSP can download your games straight from this server.
        Make an address for each console and enter it there. The Switch list holds NSP, NSZ, XCI and
        XCZ files, the PlayStation lists hold PKG files.
      </p>
      {path ? (
        <div className="od-acct__note od-acct__note--good" role="status">
          <p style={{ margin: 0 }}>
            Copy the address for your console now. It is not shown again, and anyone who has it can
            download what you can.
          </p>
          {lists.map((list) => {
            const address = `${window.location.origin}${path}${list.file_name}`
            return (
              <div key={list.key} className="od-acct__row">
                <div className="od-acct__row-main">
                  <p className="od-acct__row-title">{list.label}</p>
                  <code className="od-acct__link">{address}</code>
                  <p className="od-acct__row-sub">{HOW[list.key]}</p>
                </div>
                <button
                  type="button"
                  className="od-cbtn"
                  aria-label={`Copy the ${list.label} address`}
                  onClick={() => copyText(address)}
                >
                  Copy
                </button>
              </div>
            )
          })}
          <p className="od-acct__hint">
            Older consoles often cannot open an https address. If yours cannot, use the server’s
            http address on your home network.
          </p>
          <div className="od-acct__actions">
            <button type="button" className="od-cbtn" onClick={() => setPath('')}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleCreate}>
          <label className="od-acct__field">
            <span className="od-acct__label">Console name</span>
            <input
              className="od-acct__input"
              value={name}
              placeholder="Living room Switch"
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </label>
          <div className="od-acct__actions">
            <button
              type="submit"
              className="od-cbtn od-cbtn--primary"
              disabled={busy || !name.trim()}
            >
              {busy ? 'Creating…' : 'Create address'}
            </button>
          </div>
          <p className="od-acct__hint">To cut a console off, revoke it under API tokens.</p>
        </form>
      )}
      <HandheldApps />
    </>
  )
}
