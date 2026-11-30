import { Icon } from './symbols';

export function Trophy({ label }: { label: string }) {
  return (
    <span className="title-trophy" role="img" aria-label={label} title={label}>
      <Icon name="trophy" />
    </span>
  );
}
