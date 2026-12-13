import type { ReactNode } from 'react';

export type StepState = 'done' | 'current' | 'failed' | 'upcoming';
export type Step = { label: string; sub?: ReactNode; state: StepState };

const STATE_WORDS: Record<StepState, string> = {
  done: 'done',
  current: 'in progress',
  failed: 'failed',
  upcoming: 'not started',
};

/**
 * Horizontal progress steps: done (leaf ✓), current (spinning quill ring), failed (chili ✕), upcoming (grey).
 * Pass extra props (data-testid etc.) through to the list.
 */
export function Stepper({ steps, label = 'Progress', ...rest }: { steps: Step[]; label?: string } & Record<`data-${string}`, string>) {
  return (
    <ol aria-label={label} className="grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} {...rest}>
      {steps.map((step, i) => {
        const next = steps[i + 1];
        return (
          <li key={step.label} className="relative flex flex-col items-center px-1 text-center" aria-current={step.state === 'current' ? 'step' : undefined}>
            {next && (
              <span aria-hidden className={`absolute left-1/2 top-[13px] h-[3px] w-full ${step.state === 'done' ? 'bg-leaf' : 'bg-line'}`} />
            )}
            <StepDot state={step.state} />
            <span className={`mt-2 text-xs font-semibold ${step.state === 'current' ? 'text-quill' : step.state === 'failed' ? 'text-chili' : step.state === 'upcoming' ? 'text-muted' : 'text-ink'}`}>
              {step.label}
              <span className="sr-only">: {STATE_WORDS[step.state]}</span>
            </span>
            {step.sub && <span className={`mt-0.5 text-[11px] ${step.state === 'failed' ? 'text-chili' : step.state === 'current' ? 'text-quill' : 'text-muted'}`}>{step.sub}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function StepDot({ state }: { state: StepState }) {
  const base = 'relative z-10 grid h-7 w-7 place-items-center rounded-full text-sm font-bold';
  if (state === 'done') return <span aria-hidden className={`${base} bg-leaf text-white`}>✓</span>;
  if (state === 'failed') return <span aria-hidden className={`${base} bg-chili text-white`}>✕</span>;
  if (state === 'current') {
    return (
      <span aria-hidden className={`${base} bg-white`}>
        <span className="absolute inset-0 rounded-full border-[3px] border-quill border-r-quill-soft motion-safe:animate-spin" />
      </span>
    );
  }
  return <span aria-hidden className={`${base} bg-stone-300`} />;
}
