import type { ReactNode } from "react";
import Icon from "../../shared/icon/icon";
import { Heading, PageHeader } from "../../main-layout/main-layout";
import "./domain-wizard.css";

export type WizardStep = 1 | 2 | 3;

type DomainWizardProps = {
  mode?: "create" | "edit";
  domainDisplayName?: string;
  stepTitle?: ReactNode;
  step: WizardStep;
  canContinue: boolean;
  canNavigateToStep?: (step: WizardStep) => boolean;
  saving: boolean;
  error?: string;
  onStepChange: (step: WizardStep) => void;
  onBack: () => void;
  onNext: () => void;
  onGenerate: () => void;
  onCancel: () => void;
  children: ReactNode;
};

export default function DomainWizard({
  mode = "create",
  domainDisplayName,
  stepTitle,
  step,
  canContinue,
  canNavigateToStep = targetStep => targetStep <= step,
  saving,
  error,
  onStepChange,
  onBack,
  onNext,
  onGenerate,
  onCancel,
  children,
}: DomainWizardProps) {
  const steps = mode === "edit"
    ? [["1", "Append Sources", "Existing and new tables, views, or entities"], ["2", "Design entities", "Existing and new entity fields"], ["3", "Summary", "Review domain updates"]]
    : [["1", "Source", "Database tables and views"], ["2", "Design entities", "Entity fields and relations"], ["3", "Generate", "Domain identity"]];
  const finalStep = 3;
  const sidebar = (
    <aside className="domain-wizard-sidebar">
      <div className="domain-steps" aria-label={`Domain ${mode} steps`}>
        {steps.map(([number, label, description]) => (
          <button key={number} type="button" className={step === Number(number) ? "active" : step > Number(number) ? "complete" : ""} onClick={() => onStepChange(Number(number) as WizardStep)} disabled={!canNavigateToStep(Number(number) as WizardStep)}>
            <strong>{step > Number(number) ? "✓" : number}</strong><span><b>{label}</b><small>{description}</small></span>
          </button>
        ))}
      </div>
      <footer className="domain-wizard-footer">
        <button type="button" className="button secondary" onClick={onBack} disabled={step === 1 || saving}><Icon name="arrow-left" size={14} /> Back</button>
        <button type="button" className="button primary" onClick={onNext} disabled={step === finalStep || !canContinue || saving}>Next <Icon name="arrow-right" size={14} /></button>
        <button type="button" className="button secondary domain-footer-cancel" onClick={onCancel}>Cancel</button>
      </footer>
    </aside>
  );

  return (
    <div className="domain-wizard">
      <PageHeader>
        <Heading
          icon="schema"
          title={mode === "edit" ? "Edit domain" : "New domain"}
          text={mode === "edit" ? "Add tables, review entity changes, and apply them to the domain." : "Choose a source, prepare its entities, and generate query-ready metadata."}
          actions={<>
            <span className="domain-progress">STEP {step} OF {finalStep}</span>
            <button type="button" className="button secondary" onClick={onCancel}>Cancel</button>
          </>}
        />
      </PageHeader>
      {error && <p className="domain-error" role="alert">{error}</p>}
      <div className="domain-wizard-body">
        {sidebar}
        <div className="domain-step-panel">
          {((mode === "edit" && domainDisplayName) || stepTitle) && (
            <div className="domain-step-heading">
              {mode === "edit" && domainDisplayName && <h2 className="domain-edit-name">{domainDisplayName}</h2>}
              {stepTitle}
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}
