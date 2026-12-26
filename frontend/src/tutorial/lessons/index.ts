import type { Lesson } from '../types'
import { arrangement } from './arrangement'
import { audioEditing } from './audioEditing'
import { automation } from './automation'
import { balance } from './balance'
import { chords } from './chords'
import { compression } from './compression'
import { drumGroove } from './drumGroove'
import { eq } from './eq'
import { firstLoop } from './firstLoop'
import { mastering } from './mastering'
import { recording } from './recording'
import { session } from './session'
import { sidechain } from './sidechain'
import { soundDesign } from './soundDesign'
import { space } from './space'

export const COURSES: { title: string; lessons: Lesson[] }[] = [
  { title: 'Start here', lessons: [firstLoop, drumGroove, chords] },
  { title: 'Make music', lessons: [soundDesign, automation, arrangement, session, recording, audioEditing] },
  { title: 'Mix and master', lessons: [balance, eq, compression, sidechain, space, mastering] },
]
export const LESSONS = COURSES.flatMap((c) => c.lessons)
export const lessonAfter = (lesson: Lesson): Lesson | undefined => LESSONS[LESSONS.indexOf(lesson) + 1]
