import Link from 'next/link';
import { Icon } from './symbols';

export type SurveyProgress = { stage: 'new' | 'started' | 'done'; picks: number; submitted: number; pilots: number };

// What the button says at each stage: start it, come back to it, or look over what was sent
const action = { new: 'Take the salary survey', started: 'Finish your salary survey', done: 'Review your salaries' } as const;

// The way into the salary survey for a signed-up pilot. As a button alone it sits in the league home's banner;
// as a card it leads the draft room, saying what the survey is and how far they have got.
export function SurveyPrompt({ href, progress, card = false }: { href: string; progress: SurveyProgress; card?: boolean }) {
  const button = (
    <Link className={'button ' + (progress.stage === 'done' ? '' : 'primary')} href={href}>
      {action[progress.stage]}
    </Link>
  );
  if (!card) return button;
  const said =
    progress.stage === 'new'
      ? 'Help set this season’s salaries. Pick between pilots in quick head-to-heads, then check the salaries they suggest. Your answers are seen only by the league’s operators.'
      : progress.stage === 'started'
        ? progress.submitted
          ? (progress.pilots - progress.submitted === 1 ? 'One pilot needs' : progress.pilots - progress.submitted + ' pilots need') + ' a salary from you, such as a new sign-up.'
          : 'You’ve made ' + progress.picks + (progress.picks === 1 ? ' pick' : ' picks') + '. Finish your head-to-heads and submit your salaries before the draft.'
        : 'You’ve suggested a salary for every pilot. You can change them until the operators lock salaries in.';
  return (
    <section className={'survey-prompt' + (progress.stage === 'done' ? ' done' : '')} aria-labelledby="survey-prompt-title">
      <span className="survey-prompt-mark" aria-hidden="true"><Icon name={progress.stage === 'done' ? 'check' : 'chart'} /></span>
      <div>
        <h2 id="survey-prompt-title">Salary survey</h2>
        <p>{said}</p>
      </div>
      {button}
    </section>
  );
}
