export interface StemLabel {
  /** Short display name for the lane, e.g. "Vocals". */
  title: string
  /** Where it came from, shown small underneath, e.g. "my-song.wav". */
  subtitle: string
  /** Waveform / accent colour for the lane. */
  color: string
}

const STEM_STYLES: Record<string, { title: string; color: string }> = {
  vocals: { title: 'Vocals', color: '#f0a868' },
  drums: { title: 'Drums', color: '#f07f8e' },
  bass: { title: 'Bass', color: '#7aa2f7' },
  other: { title: 'Other', color: '#9ece6a' },
}

const DEFAULT_COLOR = '#c084fc'

/**
 * Tracks are named "<file> · <stem>" when they come from separation (see addTrackFromStem),
 * and moved pieces get "<name> (moved)". Split that into a bold stem title plus a quiet
 * source subtitle, and give each stem kind its own colour — four lanes all reading
 * "my-song.wav …" truncated are impossible to tell apart at a glance.
 */
export function describeTrack(name: string): StemLabel {
  const [source, ...rest] = name.split(' · ')
  const tail = rest.join(' · ')
  if (!tail) return { title: name, subtitle: '', color: DEFAULT_COLOR }

  // Derived lanes carry a suffix like "(moved)" or "(copy)"; keep it but colour by stem kind.
  const SUFFIX = /\s*\((moved|movido|copy)\)/i
  const movedSuffix = tail.match(SUFFIX)?.[0] ?? ''
  const kind = tail.replace(SUFFIX, '').trim().toLowerCase()
  const style = STEM_STYLES[kind]
  return {
    title: (style?.title ?? kind.charAt(0).toUpperCase() + kind.slice(1)) + movedSuffix,
    subtitle: source,
    color: style?.color ?? DEFAULT_COLOR,
  }
}

/** Offered in the track menu, and dealt out in turn to new tracks. */
export const TRACK_COLORS = ['#46b4d8', '#ff7d42', '#7ee0a1', '#e8b34b', '#f27fa8', '#7aa2f7', '#cdf53c', '#c084fc', '#ff5a46', '#ffe3d2']

/** The same tracks in greys, far enough apart that neighbours don't blend. */
const TONES = ['#9a9a9a', '#c4c4c4', '#acacac', '#dedede', '#8e8e8e', '#b8b8b8', '#e6e6e6', '#a3a3a3', '#d0d0d0', '#f0f0f0']

/**
 * The interface is black and white, so tracks are drawn in a grey that stands for their colour.
 * Projects keep the real one: other apps and older saves still read it.
 */
export function trackTone(track: { name: string; color?: string }): string {
  const color = track.color ?? describeTrack(track.name).color
  const known = TONES[TRACK_COLORS.indexOf(color)]
  if (known) return known
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16) || 0)
  const light = Math.round(142 + ((r * 0.3 + g * 0.59 + b * 0.11) / 255) * 90)
  return `rgb(${light}, ${light}, ${light})`
}
