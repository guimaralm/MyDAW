import { describe, expect, it } from 'vitest'
import { automationTargets } from '../lib/automationTargets'
import { EXAMPLE_SONGS, buildSong } from '../lib/exampleSongs'
import { pitchOf, readPattern } from '../lib/pattern'
import { SCALES } from '../lib/scales'

it('reads note names the way Ableton writes them', () => {
  expect([pitchOf('C3'), pitchOf('F#2'), pitchOf('Bb3')]).toEqual([60, 54, 70])
})

describe.each(EXAMPLE_SONGS)('$name', (song) => {
  const project = buildSong(song)
  const parts = song.parts()

  it('only asks for parts and patterns that exist, and uses them all', () => {
    const used = new Set(song.sections.flatMap((s) => Object.entries(s.play).map((e) => e.join('/'))))
    const defined = parts.flatMap((p) => Object.keys(p.patterns).map((k) => `${p.name}/${k}`))
    expect([...used].sort()).toEqual(defined.sort())
  })
  it('has patterns that fill whole bars and fit their sections', () => {
    for (const part of parts) {
      for (const key of Object.keys(part.patterns)) {
        const bars = readPattern(part.patterns[key]).lengthBeats / 4
        expect(Number.isInteger(bars) || part.name === 'Machine', `${part.name}/${key}: ${bars} bars`).toBe(true)
        // A phrase may run on through neighbouring sections, but has to be finished when it stops.
        let run = 0
        for (const section of [...song.sections, { bars: 0, play: {} as Record<string, string> }]) {
          if (section.play[part.name] === key) run += section.bars
          else {
            expect(run % bars, `${part.name}/${key} is cut short`).toBe(0)
            run = 0
          }
        }
      }
    }
  })
  it('points automation at real parameters and names a real scale', () => {
    for (const lane of project.automation) {
      const track = project.tracks.find((t) => t.id === lane.trackId)!
      expect(automationTargets(track, project).map((t) => t.target)).toContain(lane.target)
    }
    expect(Object.keys(SCALES)).toContain(song.scale.name)
  })
})
