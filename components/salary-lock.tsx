import type { SeasonView } from '@/src/service';
import { Command, Setting } from './league';

// Locking salaries in makes them final: the draft room stops marking them as provisional and the salary
// survey closes. Unlocking undoes both. Operators decide this until the draft starts.
export function SalaryLock({ s }: { s: SeasonView }) {
  if (s.draft || s.draftFinished || s.matches.length) return null;
  const ids = Object.keys(s.players).map(Number);
  const missing = ids.filter((id) => !Number.isFinite(s.salaries[id])).length;
  return s.salariesFinal ? (
    <Setting name="Salaries are locked in" note="The draft room shows them as final and the salary survey is closed. Unlock them to change a salary or reopen the survey.">
      <Command s={s} command="lockSalaries" fields={{ final: 'no' }} label="Unlock salaries" />
    </Setting>
  ) : (
    <Setting
      name="Lock in salaries"
      note={
        'Until then the draft room marks salaries as not final and signed-up pilots can take the salary survey. Locking closes the survey.' +
        (missing ? ' ' + (missing === 1 ? 'One pilot still needs' : missing + ' pilots still need') + ' a salary first.' : '')
      }
    >
      <Command s={s} command="lockSalaries" fields={{ final: 'yes' }} label="Lock in salaries" weight="primary" />
    </Setting>
  );
}
