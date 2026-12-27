import React from 'react';
import { ChevronDown, ChevronRight, type LucideIcon } from 'lucide-react';

interface SettingsRowProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'value' | 'children'> {
  icon: LucideIcon;
  label: React.ReactNode;
  value?: React.ReactNode;
  /** Only rows that open something carry an arrow. */
  opens?: boolean;
  /** For a row that opens its content in place: the arrow points down while it is open. */
  expanded?: boolean;
  /** A control at the end of the row, such as a switch. */
  children?: React.ReactNode;
  testId?: string;
}

/** One line of the Settings lists: icon, label, value and, only when it opens something, an arrow. */
export const SettingsRow: React.FC<SettingsRowProps> = ({ icon: Icon, label, value, opens, expanded, children, testId, onClick, ...button }) => {
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const content = (
    <>
      <Icon className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
      <span className="min-w-0 flex-1" data-row-label>
        {label}
      </span>
      {value !== undefined && <span className="min-w-0 truncate text-label-secondary">{value}</span>}
      {children}
      {opens && <Chevron className="h-4 w-4 shrink-0 text-label-tertiary" aria-hidden="true" data-row-chevron />}
    </>
  );
  const className = 'flex w-full items-center gap-3 px-4 py-3 text-left text-[15px] text-label';
  return onClick ? (
    <button type="button" onClick={onClick} aria-expanded={expanded} className={className} data-settings-row data-testid={testId} {...button}>
      {content}
    </button>
  ) : (
    <div className={className} data-settings-row data-testid={testId}>
      {content}
    </div>
  );
};
