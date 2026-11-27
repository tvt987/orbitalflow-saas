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
    onAllowed();
  };

  return (
    <button
      type={type}
      data-testid={testId}
      data-rbac-allowed={evaluation.allowed ? 'true' : 'false'}
      aria-disabled={!evaluation.allowed}
      title={evaluation.allowed ? undefined : evaluation.message}
      onClick={handleClick}
      className={`inline-flex items-center justify-center gap-1.5 transition-colors ${
        evaluation.allowed
          ? `${className} cursor-pointer`
          : `${className} opacity-55 cursor-not-allowed ring-1 ring-amber-400/50`
      }`}
    >
      {!evaluation.allowed && <LockIcon className="w-3.5 h-3.5 shrink-0" />}
      {children}
    </button>
  );
};
