import { loadInstrument } from '../actions'
import { makeDevice } from '../audio-engine/devices/presets'
import { isInstrument } from '../audio-engine/devices/params'
import { RACK_PRESETS, rackContents, withContents } from './racks'
import { useProjectStore } from '../stores/projectStore'
import { setUi, toast } from '../stores/uiStore'
import type { DragDevice } from './drag'

/** Put a device from the browser on a track: instruments replace, effects are added at the end. */
export function placeDevice(d: DragDevice, trackId: string | null): void {
  const device = makeDevice(d.type, d.params)
  if (isInstrument(d.type)) {
    loadInstrument(device, trackId, d.name)
    return
  }
  if (!trackId) {
    toast('Select a track first, or drag the effect onto one', true)
    return
  }
  const store = useProjectStore.getState()
  // A pump preset is useless without something to duck from, so look for a kick.
  if (d.type === 'compressor' && /sidechain/i.test(d.name)) {
    const kick = store.tracks.find((t) => t.id !== trackId && /kick|bombo|drum|bater/i.test(t.name))
    if (kick) device.sidechainTrackId = kick.id
  }
  store.addDevice(trackId, device)
  setUi({ selectedTrackId: trackId, detail: 'devices' })
}

/** Fill a rack from a preset, replacing what is in it. */
export function loadRackPreset(owner: string, rackId: string, name: string): void {
  const preset = RACK_PRESETS.find((p) => p.name === name)
  if (!preset) return
  useProjectStore.getState().editDevices(owner, (list) => {
    const old = withContents(list, rackId).slice(1)
    return [...list.filter((d) => !old.includes(d.id)).map((d) => (d.id === rackId ? { ...d, params: { ...preset.params } } : d)), ...rackContents(name, rackId)]
  })
}
