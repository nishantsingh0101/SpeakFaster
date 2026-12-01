/**
 * Evidence.tsx
 * What we knew before real people: the A/A check and two simulated runs.
 * Every number is Flagsmith's own analysis of simulated participants on a
 * separate self-hosted Flagsmith (README, "Results"), and is labelled as
 * simulated wherever it shows. The live board above is the real experiment.
 */

const REPO = 'https://github.com/nishantsingh0101/SpeakFaster'

interface Finding {
  label: string
  headline: string
  unit: string
  lines: string[]
}

const FINDINGS: Finding[] = [
  {
    label: 'A/A check · 120 vs 120',
    headline: '49.6%',
    unit: 'chance to win, with identical boards',
    lines: ['Both arms got the phrase bank.', 'A fair measurement finds no winner, and Flagsmith found none: a coin flip.'],
  },
  {
    label: 'Run 1 · 113 vs 127',
    headline: '13%',
    unit: 'faster with AI replies (99.1% chance)',
    lines: ['Gave up and spelled 26% less often.', 'Said what they meant: no credible difference.'],
  },
  {
    label: 'Run 2 · 119 vs 121',
    headline: '16%',
    unit: 'faster with AI replies (over 99% chance)',
    lines: ['13.8 s against 11.6 s per answer. Spelled 32% less often.', 'Said what they meant: -1.4%, no credible difference.'],
  },
]

export function Evidence() {
  return (
    <section id="evidence" className="bg-olive px-5 py-24 md:px-10 md:py-36">
      <p className="label text-mute">Before real people · clearly simulated</p>
      <h2 className="display mt-6 text-[clamp(3rem,8vw,8.6rem)]">
        We tested
        <br />
        <span className="accent text-signal">the test first.</span>
      </h2>
      <p className="mt-8 max-w-3xl text-xl leading-relaxed text-bone-2">
        Simulated people, each with their own reading, pointing and spelling speed, went through the real flag, the real
        replies and the real Flagsmith SDK, on a separate self-hosted Flagsmith. Every number below is Flagsmith's own
        Bayesian analysis.
      </p>

      <div className="mt-16 grid gap-px bg-bone/10 md:mt-20 md:grid-cols-3">
        {FINDINGS.map((f) => (
          <article key={f.label} className="flex flex-col gap-6 bg-olive py-8 md:p-8">
            <p className="label text-signal">{f.label}</p>
            <p className="display tnum text-[clamp(4rem,8vw,7rem)] leading-none">{f.headline}</p>
            <p className="text-lg text-bone">{f.unit}</p>
            <ul className="space-y-2 text-lg leading-relaxed text-bone-2">
              {f.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      <div className="mt-14 max-w-3xl space-y-4 text-xl leading-relaxed text-bone-2">
        <p>
          Under the rule we wrote before any data, that predicts <span className="text-signal">ship AI replies</span>. It is
          a prediction, not the answer: simulated people never get tired or hesitate, and real ones do. The live board
          above is the real test.
        </p>
        <p className="label text-mute">
          <a className="underline decoration-bone/30 underline-offset-4 hover:text-bone" href={`${REPO}/blob/main/PREREGISTRATION.md`} target="_blank" rel="noreferrer">
            The pre-registration
          </a>{' '}
          ·{' '}
          <a className="underline decoration-bone/30 underline-offset-4 hover:text-bone" href={`${REPO}#7-results`} target="_blank" rel="noreferrer">
            How the simulation works
          </a>
        </p>
      </div>
    </section>
  )
}
