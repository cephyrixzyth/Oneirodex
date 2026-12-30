import { useEffect, useRef, useState } from 'react'
import { Button } from '@oneirodex/ui'
import { useVoiceCall, voiceCall } from '../voice/voiceCall'
import './VoiceLobby.css'

function Screen({ stream, name }: { stream: MediaStream; name: string }) {
  const video = useRef<HTMLVideoElement | null>(null)
  useEffect(() => {
    if (!video.current) return
    video.current.srcObject = stream
    void video.current.play().catch(() => {})
  }, [stream])
  return (
    <figure className="od-voice-bar__screen">
      {/* The sound of a screen is played with the voices. */}
      <video ref={video} muted playsInline aria-label={`${name}'s screen`} />
      <figcaption>
        <span>{name}&apos;s screen</span>
        <Button onClick={() => void video.current?.requestFullscreen?.()}>Full screen</Button>
      </figcaption>
    </figure>
  )
}

const MIC = { on: 'Mute', muted: 'Unmute', none: 'Use microphone', asking: 'Asking…' }

/** The voice room this member is in, on every page. */
export function VoiceBar() {
  const call = useVoiceCall()
  const [hidden, setHidden] = useState(false)
  if (call.status === 'out') return null
  const shown = call.people.filter(({ screen, me }) => screen && !me)
  const others = call.people.length - 1
  return (
    <section className="od-voice-bar" aria-label="Voice">
      {shown.length && !hidden ? (
        <div className="od-voice-bar__screens">
          {shown.map(({ seat, screen, name }) => (
            <Screen key={seat} stream={screen!} name={name} />
          ))}
        </div>
      ) : null}
      {call.problem ? (
        <p className="od-voice-bar__problem" role="status">
          {call.problem}
        </p>
      ) : null}
      <div className="od-voice-bar__row">
        <span className="od-voice-bar__name">
          <strong>{call.label}</strong>
          <span>
            {call.status === 'joining'
              ? 'Joining…'
              : others > 0
                ? `You and ${others} ${others === 1 ? 'other' : 'others'}`
                : 'Only you so far'}
          </span>
        </span>
        {call.listening ? null : (
          <Button
            aria-pressed={call.mic === 'muted'}
            disabled={call.mic === 'asking'}
            onClick={() => void voiceCall.toggleMic()}
          >
            {MIC[call.mic]}
          </Button>
        )}
        {call.mayShare ? (
          <Button aria-pressed={call.sharing} onClick={() => void voiceCall.toggleScreen()}>
            {call.sharing ? 'Stop sharing' : 'Share screen'}
          </Button>
        ) : null}
        {shown.length ? (
          <Button onClick={() => setHidden(!hidden)}>
            {hidden ? 'Show screen' : 'Hide screen'}
          </Button>
        ) : null}
        <Button onClick={() => void voiceCall.leave()}>Leave</Button>
      </div>
    </section>
  )
}
