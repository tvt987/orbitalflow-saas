import React from 'react';
import {
  type Capability,
  type PolicyEvaluation,
  type RbacRole,
  evaluatePolicy,
} from '../engines/rbacEngine';
import { LockIcon } from './Icons';

interface GuardedButtonProps {
  role: RbacRole;
  capability: Capability;
  orgId: string;
  targetName: string;
  onAllowed: () => void;
  onDenied: (evaluation: PolicyEvaluation, targetName: string) => void;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
  title?: string;
  children: React.ReactNode;
  testId?: string;
  type?: 'button' | 'submit';
}

export const GuardedButton: React.FC<GuardedButtonProps> = ({
  role,
  capability,
  orgId,
  targetName,
  onAllowed,
  onDenied,
  className = '',
  style,
  disabled = false,
  title,
  children,
  testId,
  type = 'button',
}) => {
  const evaluation = evaluatePolicy({
    role,
    capability,
    actorTenantId: orgId,
    resourceTenantId: orgId,
  });

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!evaluation.allowed) {
      e.preventDefault();
      e.stopPropagation();
      onDenied(evaluation, targetName);
      return;
    }
    if (disabled) {
      e.preventDefault();
      return;
    }
    onAllowed();
  };

  return (
    <button
      type={type}
      data-testid={testId}
      data-rbac-allowed={evaluation.allowed ? 'true' : 'false'}
      aria-disabled={!evaluation.allowed || disabled}
      disabled={evaluation.allowed ? disabled : false}
      title={evaluation.allowed ? title : evaluation.message}
      style={style}
      onClick={handleClick}
      className={`inline-flex items-center justify-center gap-1.5 transition-colors ${
        evaluation.allowed
          ? `${className} ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`
          : `${className} opacity-55 cursor-not-allowed ring-1 ring-amber-400/50`
      }`}
    >
      {!evaluation.allowed && <LockIcon className="w-3.5 h-3.5 shrink-0" />}
      {children}
    </button>
  );
};
