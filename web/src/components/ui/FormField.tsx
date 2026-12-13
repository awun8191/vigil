import { useId, type ReactNode } from 'react';

export interface FormFieldRenderProps {
  id: string;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
  'aria-required'?: true;
}

export interface FormFieldProps {
  label: string;
  id?: string;
  hideLabel?: boolean;
  required?: boolean;
  hint?: string;
  error?: string | null;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
  labelClassName?: string;
  children: (fieldProps: FormFieldRenderProps) => ReactNode;
}

/**
 * Shared accessible form field primitive.
 * Generates stable IDs via React useId(), binds <label htmlFor> to the control,
 * and wires aria-invalid and aria-describedby for hints and inline validation errors.
 */
export function FormField({
  label,
  id,
  hideLabel = false,
  required = false,
  hint,
  error,
  invalid,
  describedBy,
  className,
  labelClassName,
  children,
}: FormFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const isInvalid = Boolean(invalid || error);

  const describedByIds = [
    hint ? hintId : null,
    error ? errorId : null,
    describedBy || null,
  ]
    .filter(Boolean)
    .join(' ');

  const fieldProps: FormFieldRenderProps = {
    id: fieldId,
    ...(isInvalid ? { 'aria-invalid': true as const } : {}),
    ...(describedByIds ? { 'aria-describedby': describedByIds } : {}),
    ...(required ? { 'aria-required': true as const } : {}),
  };

  return (
    <div className={className}>
      <label
        htmlFor={fieldId}
        className={
          hideLabel
            ? 'sr-only'
            : (labelClassName ?? 'mb-1 block text-[11.5px] font-medium text-[var(--text-muted)]')
        }
      >
        {label}
        {required && !hideLabel ? (
          <span aria-hidden="true" className="ml-0.5 text-[var(--signal-vermilion)]">
            *
          </span>
        ) : null}
      </label>
      {children(fieldProps)}
      {hint ? (
        <p id={hintId} className="mt-1 text-[11px] text-[var(--text-muted)]">
          {hint}
        </p>
      ) : null}
      {error ? (
        <FormFeedback id={errorId} tone="error" className="mt-1 text-[11.5px]">
          {error}
        </FormFeedback>
      ) : null}
    </div>
  );
}

export interface FieldGroupProps {
  legend: string;
  mode?: 'fieldset' | 'radiogroup';
  description?: string;
  className?: string;
  legendClassName?: string;
  groupClassName?: string;
  children: ReactNode;
}

/**
 * Shared accessible group primitive for related form controls.
 * Renders native <fieldset>/<legend> for checkbox or input groups, or
 * role="radiogroup" with aria-labelledby for custom button-based radio controls.
 */
export function FieldGroup({
  legend,
  mode = 'fieldset',
  description,
  className,
  legendClassName,
  groupClassName,
  children,
}: FieldGroupProps) {
  const legendId = useId();

  if (mode === 'radiogroup') {
    return (
      <div className={className}>
        <span
          id={legendId}
          className={
            legendClassName ?? 'mb-1 block text-[11.5px] font-medium text-[var(--text-muted)]'
          }
        >
          {legend}
        </span>
        {description ? (
          <p className="mb-1.5 text-[11.5px] text-[var(--text-muted)]">{description}</p>
        ) : null}
        <div role="radiogroup" aria-labelledby={legendId} className={groupClassName}>
          {children}
        </div>
      </div>
    );
  }

  return (
    <fieldset className={className}>
      <legend
        className={
          legendClassName ?? 'text-[12px] font-medium text-[var(--text)]'
        }
      >
        {legend}
      </legend>
      {description ? (
        <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{description}</p>
      ) : null}
      <div className={groupClassName}>{children}</div>
    </fieldset>
  );
}

export interface FormFeedbackProps {
  id?: string;
  tone: 'error' | 'status' | 'success';
  as?: 'p' | 'div';
  className?: string;
  children: ReactNode;
}

const FEEDBACK_TONE_CLASS: Record<FormFeedbackProps['tone'], string> = {
  error: 'text-[var(--signal-vermilion)]',
  status: 'text-[var(--text-muted)]',
  success: 'text-[var(--signal-emerald)]',
};

/**
 * Live feedback region for form validation errors and status updates.
 * Uses role="alert" for errors and role="status" for non-error updates.
 */
export function FormFeedback({
  id,
  tone,
  as = 'p',
  className,
  children,
}: FormFeedbackProps) {
  const role = tone === 'error' ? 'alert' : 'status';
  const classes = `${FEEDBACK_TONE_CLASS[tone]} ${className ?? 'text-[12px]'}`.trim();

  if (as === 'div') {
    return (
      <div id={id} role={role} className={classes}>
        {children}
      </div>
    );
  }

  return (
    <p id={id} role={role} className={classes}>
      {children}
    </p>
  );
}
