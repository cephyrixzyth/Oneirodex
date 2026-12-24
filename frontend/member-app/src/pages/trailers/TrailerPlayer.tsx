import { useEffect, useRef, useState } from 'react'
import { buildEmbedSrc, followYouTubeFrame, YOUTUBE_STATE } from './trailersHelpers'

/** A trailer in a plain embed, followed through its messages for auto-advance. */

const NO_PLAY_TIMEOUT_MS = 20_000

export function TrailerPlayer({
  videoId,
  skipFirst,
  settingsRef,
  onAdvance,
  title,
  gameUuid,
}: LooseProps) {
  const frameRef = useRef<any>(null)
  const advanceRef = useRef(onAdvance)
  const [src] = useState(() => buildEmbedSrc(videoId, skipFirst))

  useEffect(() => {
    advanceRef.current = onAdvance
  }, [onAdvance])

  useEffect(() => {
    let cancelled = false
    let timer: any = null
    let playedSeconds = 0
    let isPlaying = false
    // A removed or embed-blocked video never plays and never ends, which would
    // park an unattended loop on it. Move on if nothing starts.
    let stalled: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      stalled = null
      if (!cancelled && settingsRef.current.enabled) advanceRef.current?.()
    }, NO_PLAY_TIMEOUT_MS)

    function clearStalled() {
      if (stalled) {
        clearTimeout(stalled)
        stalled = null
      }
    }

    function stopTimer() {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
      playedSeconds = 0
      isPlaying = false
    }

    function startTimer() {
      if (timer) {
        return
      }
      timer = setInterval(() => {
        if (!isPlaying) {
          return
        }
        playedSeconds += 1
        const { skipAfter } = settingsRef.current
        if (skipAfter > 0 && playedSeconds >= skipAfter) {
          stopTimer()
          advanceRef.current?.()
        }
      }, 1000)
    }

    const unfollow = followYouTubeFrame(frameRef.current, {
      onState: (state) => {
        if (state === YOUTUBE_STATE.PLAYING) {
          clearStalled()
          isPlaying = true
          startTimer()
        } else if (state === YOUTUBE_STATE.PAUSED) {
          isPlaying = false
        } else if (state === YOUTUBE_STATE.ENDED) {
          stopTimer()
          if (settingsRef.current.enabled) advanceRef.current?.()
        }
      },
      onError: () => {
        clearStalled()
        stopTimer()
        if (settingsRef.current.enabled) advanceRef.current?.()
      },
    })

    return () => {
      cancelled = true
      clearStalled()
      stopTimer()
      unfollow()
    }
  }, [videoId, settingsRef])

  return (
    /* The CRT bezel is a generated transparent overlay in TrailersPage.css.
       The frame is decorative; the iframe remains the accessible video. */
    <div className="od-trailers__set">
      {/* The title leads the set.
          It sat under the cabinet, below the bezel and the knobs, so on a tall
          player you were watching something for several seconds before the page
          told you what it was — and on a short window it fell below the fold
          entirely. Above the frame it is the first thing read, which is the
          order a title and its video belong in. Still a link, because "what am
          I watching" and "take me to it" are the same question. */}
      {title ? (
        <p className="od-trailers__caption">
          <a className="od-trailers__title-link" href={`/game_details/${gameUuid}`}>
            {title}
          </a>
        </p>
      ) : null}
      <div className="od-trailers__video">
        <iframe
          ref={frameRef}
          title={title ? `Trailer — ${title}` : 'Game trailer'}
          src={src}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
        />
        <span className="od-trailers__scanlines" aria-hidden="true" />
        <span className="od-trailers__glare" aria-hidden="true" />
      </div>
    </div>
  )
}
