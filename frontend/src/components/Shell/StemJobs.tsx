import { useStemJobStore, type StemJob } from '../../stores/stemJobStore'

const STATUS_LABEL: Record<StemJob['status'], string> = {
  uploading: 'Uploading…',
  queued: 'Queued…',
  processing: 'Separating into vocals, drums, bass and other…',
  done: 'Done',
  error: 'Error',
}

export function StemJobs() {
  const { jobs, removeJob } = useStemJobStore()
  return (
    <div className="flex flex-col gap-2">
      {jobs.map((job) => (
        <div key={job.id} className="flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--bg-panel)] px-4 py-2.5">
          <span className="truncate text-xs">{job.fileName}</span>
          <span className={`text-right text-[11px] ${job.status === 'error' ? 'text-[var(--danger)]' : 'animate-pulse text-[var(--text-dim)]'}`}>
            {job.status === 'error' ? `Couldn't split it: ${job.error}. You can still import the song whole.` : STATUS_LABEL[job.status]}
          </span>
          {job.status === 'error' && <button type="button" aria-label="Dismiss" onClick={() => removeJob(job.id)} className="text-[var(--text-faint)] hover:text-[var(--text)]">✕</button>}
        </div>
      ))}
    </div>
  )
}
