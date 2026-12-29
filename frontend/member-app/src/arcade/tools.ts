import * as THREE from 'three'

/** Upright, so that all of it fits a frame on the wall. */
const PHOTO = { width: 888, height: 1280 }

/** A flashlight, and an instant camera. */
export function createTools(renderer: THREE.WebGLRenderer, scene: THREE.Scene, head: THREE.Camera) {
  // On good graphics it is always there, only dark: a light that comes and goes builds every
  // material anew.
  const lamp = new THREE.SpotLight('#fff3dd', 0, 14, 0.45, 0.6, 0.5)
  lamp.castShadow = false
  const holder = new THREE.Group()
  holder.add(lamp, lamp.target)
  lamp.target.position.set(0, 0, -1)
  scene.add(holder)
  let on = false
  let sparing = false
  const lens = new THREE.PerspectiveCamera(66, PHOTO.width / PHOTO.height, 0.05, 60)
  let film: THREE.WebGLRenderTarget | null = null
  let busy = false
  return {
    get on() {
      return on
    },
    light(next = !on) {
      on = next
      if (!on) lamp.intensity = 0
      lamp.visible = on || !sparing
    },
    /** Leaves the light out altogether while it is off. */
    spare(next: boolean) {
      sparing = next
      lamp.visible = on || !sparing
    },
    /** It shines from a hand, or from the head. */
    tick(hand: THREE.Object3D | null, near: boolean) {
      if (!on) return
      // Right in front of a machine it would only dazzle.
      lamp.intensity = near ? 1.2 : 26
      const from = hand || head
      from.updateWorldMatrix(true, false)
      from.matrixWorld.decompose(holder.position, holder.quaternion, holder.scale)
      holder.scale.setScalar(1)
      if (!hand) {
        // A little beside the eyes, so that things throw a shape.
        holder.translateX(0.16)
        holder.translateY(-0.16)
      }
    },
    /** A photo of what somebody sees right now. */
    async photo(): Promise<Blob | null> {
      if (busy) return null
      busy = true
      try {
        film ||= Object.assign(
          new THREE.WebGLRenderTarget(PHOTO.width, PHOTO.height, {
            samples: 4,
            colorSpace: THREE.SRGBColorSpace,
            // The shader writes sRGB itself; an sRGB texture would do it once more.
            internalFormat: 'RGBA8',
          }),
          // Colours as on the screen, not as a step in between.
          { isXRRenderTarget: true },
        )
        head.updateWorldMatrix(true, false)
        head.matrixWorld.decompose(lens.position, lens.quaternion, lens.scale)
        lens.scale.setScalar(1)
        lens.updateMatrixWorld()
        const { enabled } = renderer.xr
        const before = renderer.getRenderTarget()
        renderer.xr.enabled = false
        renderer.setRenderTarget(film)
        renderer.clear()
        renderer.render(scene, lens)
        renderer.setRenderTarget(before)
        renderer.xr.enabled = enabled
        const { width, height } = PHOTO
        const raw = new Uint8Array(width * height * 4)
        await renderer.readRenderTargetPixelsAsync(film, 0, 0, width, height, raw)
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const pen = canvas.getContext('2d')
        if (!pen) return null
        const image = pen.createImageData(width, height)
        const line = width * 4
        for (let y = 0; y < height; y++)
          image.data.set(raw.subarray((height - 1 - y) * line, (height - y) * line), y * line)
        for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255
        pen.putImageData(image, 0, 0)
        return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
      } finally {
        busy = false
      }
    },
    dispose() {
      film?.dispose()
      lamp.dispose()
      holder.removeFromParent()
    },
  }
}
export type Tools = ReturnType<typeof createTools>
