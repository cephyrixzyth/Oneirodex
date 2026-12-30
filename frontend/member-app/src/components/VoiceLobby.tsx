import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import { HOUSEHOLD_LOBBY, partyRoom } from '../api/voice'
import { useVoiceDoor } from '../voice/useVoiceDoor'
import { useVoiceCall, voiceCall, type VoicePerson } from '../voice/voiceCall'
import { PageStatus } from './PageStatus'
import './VoiceLobby.css'

function names(people: string[]) {
  if (people.length < 2) return people[0] || ''
  return `${people.slice(0, -1).join(', ')} and ${people[people.length - 1]}`
}

function doing(person: VoicePerson) {
  if (person.line !== 'on') return person.line === 'lost' ? 'connecting again…' : 'connecting…'
  if (person.sharing) return 'sharing a screen'
  if (person.listens) return 'listening'
  return person.muted ? 'muted' : 'can talk'
}

/**
 * The way into a voice room, and who is in it.
 *
 * The room always follows from where this stands (a voice channel, a game
 * party or the household lobby) and is never typed: the server refuses any
 * room it cannot match to real membership.
 */
export function VoiceLobby({
  gameUuid = '',
  room: fixedRoom = '',
  compact = false,
  defaultScreenshare = false,
  roomLabel = '',
}: {
  gameUuid?: string
  room?: string
  compact?: boolean
  defaultScreenshare?: boolean
  roomLabel?: string
}) {
  const room = fixedRoom || partyRoom(gameUuid)
  const label = roomLabel || (room === HOUSEHOLD_LOBBY ? 'Household lobby' : 'Party voice')
  const door = useVoiceDoor(room)
  const call = useVoiceCall()
  const [listening, setListening] = useState(false)
  const here = call.status !== 'out' && call.room === room
  const elsewhere = call.status !== 'out' && !here

  if (!door) return null
  if (!door.enabled || !door.room) {
    if (compact) return null
    return (
      <section>
        <h2>Voice lobby</h2>
        <p className="od-more-page__lede">
          {door.enabled
            ? 'This voice room is not open to your account.'
            : 'Voice is turned off on this server. Chat and friends work without it.'}
        </p>
      </section>
    )
  }

  async function join() {
    await voiceCall.join(room, label, listening)
    if (defaultScreenshare && !listening) await voiceCall.toggleScreen()
  }

  return (
    <section className={`od-voice-lobby${compact ? ' od-voice-lobby--compact' : ''}`}>
      {compact ? <h3>{label}</h3> : <h2>Voice lobby</h2>}
      {here ? (
        <>
          <ul className="od-voice-lobby__people">
            {call.people.map((person) => (
              <li key={person.seat}>
                <strong>{person.me ? `${person.name} (you)` : person.name}</strong>{' '}
                <span>{doing(person)}</span>
              </li>
            ))}
          </ul>
          <p className="od-voice-lobby__hint">
            The bar at the bottom mutes, shares your screen and leaves. You stay in while you use
            the rest of the library.
          </p>
        </>
      ) : (
        <>
          <p className="od-voice-lobby__hint">
            {door.people.length ? `In here now: ${names(door.people)}.` : 'Nobody is in here yet.'}
            {elsewhere ? ` You are in ${call.label}; joining here leaves it.` : ''}
          </p>
          <label>
            <input
              type="checkbox"
              checked={listening}
              onChange={(event) => setListening(event.target.checked)}
            />{' '}
            Listen only
          </label>
          <Button onClick={() => void join()}>Join voice</Button>
          {call.status === 'out' && call.problem ? <PageStatus error={call.problem} /> : null}
        </>
      )}
    </section>
  )
}
