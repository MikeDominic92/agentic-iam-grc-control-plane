import type { DetailLevel } from '../lib/storage';

export type DetailToggleProps = {
  detailLevel: DetailLevel;
  onDetailLevel: (level: DetailLevel) => void;
};

export function DetailToggle({ detailLevel, onDetailLevel }: DetailToggleProps) {
  return (
    <div className="detail-toggle" role="group" aria-label="Detail level" data-testid="detail-level-toggle">
      <button type="button" aria-pressed={detailLevel === 'less'} data-testid="detail-level-less" onClick={() => onDetailLevel('less')}>
        Less details
      </button>
      <button type="button" aria-pressed={detailLevel === 'more'} data-testid="detail-level-more" onClick={() => onDetailLevel('more')}>
        More details
      </button>
    </div>
  );
}
