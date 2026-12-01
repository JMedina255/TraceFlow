import { useEffect, useRef } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Eye, Save } from 'lucide-react';
import type { MethodologyTemplateContract } from '../../types/methodology';
import { categoryLabels, fieldsForModel, parameterLabels, planningLabels, shortTemplateName } from './methodologyDraft';
import type { ParameterErrors, ParameterForm, ParameterKey } from './methodologyDraft';

const parameterHints: Partial<Record<ParameterKey, string>> = {
  sprintDurationWeeks: 'Entre 1 y 4 semanas.',
  totalCyclesEstimated: 'El total incluye el Sprint 0 y, desde dos sprints, el sprint de cierre.',
};

interface ParametersProps {
  template: MethodologyTemplateContract;
  values: ParameterForm;
  errors: ParameterErrors;
  saveError: string | null;
  saving: boolean;
  busy: boolean;
  generating: boolean;
  dirty: boolean;
  onEdit: (key: ParameterKey, value: string) => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onPreview: () => void;
  onReturn: () => void;
}

export function MethodologyParametersForm({
  template, values, errors, saveError, saving, busy, generating, dirty, onEdit, onSave, onPreview, onReturn,
}: ParametersProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const defaults = template.defaultParameters;
  const teamSize = Number(values.estimatedTeamSize);
  const outsideRange = values.estimatedTeamSize !== '' && (teamSize < defaults.minTeamSize || teamSize > defaults.maxTeamSize);

  return (
    <form onSubmit={onSave} noValidate aria-labelledby="methodology-parameters-heading"
      className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 bg-indigo-50/60 px-5 py-4">
        <div>
          <h2 id="methodology-parameters-heading" ref={heading} tabIndex={-1}
            className="text-lg font-bold text-gray-900">Parámetros de la plantilla</h2>
          <p className="mt-1 text-sm text-indigo-900">
            {shortTemplateName(template)} · {categoryLabels[template.category]} · v{template.version}
          </p>
        </div>
        <button type="button" disabled={busy} onClick={onReturn}
          className="inline-flex items-center gap-2 rounded-md border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50">
          <ArrowLeft aria-hidden="true" className="size-4" /> Cambiar plantilla
        </button>
      </div>
      <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <fieldset disabled={busy} aria-describedby="methodology-form-help" className="min-w-0">
          <legend className="text-sm font-semibold text-gray-900">Datos de planificación</legend>
          <p id="methodology-form-help" className="mb-4 mt-1 text-sm text-gray-600">
            Puedes guardar el borrador mientras completas los campos.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {fieldsForModel(template.planningModel).map(key => {
              const inputId = 'methodology-' + key;
              const description = errors[key] ?? parameterHints[key];
              return (
                <div key={key}>
                  <label htmlFor={inputId} className="mb-1.5 block text-xs font-semibold text-gray-700">
                    {parameterLabels[key]}
                  </label>
                  <input id={inputId} type={key === 'startDate' ? 'date' : 'number'} value={values[key]}
                    min={key === 'startDate' ? undefined : 1} max={key === 'sprintDurationWeeks' ? 4 : undefined}
                    step={key === 'startDate' ? undefined : 1}
                    aria-invalid={errors[key] ? true : undefined} aria-describedby={description ? inputId + '-hint' : undefined}
                    onChange={event => onEdit(key, event.target.value)}
                    className={`block min-h-10 w-full min-w-0 rounded-lg border px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${errors[key] ? 'border-red-500 bg-red-50' : 'border-gray-300 bg-white'}`}
                  />
                  {description && <p id={inputId + '-hint'} className={`mt-1 text-xs ${errors[key] ? 'text-red-700' : 'text-gray-600'}`}>{description}</p>}
                </div>
              );
            })}
          </div>
          {outsideRange && (
            <p role="status" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              La estimación está fuera del rango recomendado para esta metodología.
            </p>
          )}
        </fieldset>
        <aside className="rounded-lg border border-gray-200 bg-gray-50 p-4">
          <h3 className="text-sm font-semibold text-gray-900">Configuración de la plantilla</h3>
          <dl className="mt-3 space-y-3 text-xs">
            <div><dt className="text-gray-600">Modelo</dt><dd className="mt-0.5 font-medium text-gray-900">{planningLabels[template.planningModel]}</dd></div>
            <div><dt className="text-gray-600">Equipo recomendado</dt><dd className="mt-0.5 font-medium text-gray-900">{defaults.minTeamSize}–{defaults.maxTeamSize} integrantes</dd></div>
            <div><dt className="text-gray-600">Comité de Control de Cambios</dt><dd className="mt-0.5 font-medium text-gray-900">{defaults.requiresFormalCCB ? 'CCB formal' : 'Según política SCM'}</dd></div>
          </dl>
        </aside>
      </div>
      {saveError && <p role="alert" className="mx-5 mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{saveError}</p>}
      {Object.values(errors).some(Boolean) && <p role="alert" className="mx-5 mb-4 text-sm text-red-700">Revisa los campos señalados.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-5 py-4">
        <span role="status" className="inline-flex items-center gap-1.5 text-sm text-gray-600">
          {!dirty && !saving && <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-700" />}
          {generating ? 'Generando vista previa…' : saving ? 'Guardando en el servidor…' : dirty ? 'Cambios sin guardar' : 'Parámetros recuperados'}
        </span>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={!dirty || busy}
            className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-4 py-2.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50">
            <Save aria-hidden="true" className="size-4" /> Guardar borrador
          </button>
          <button type="button" disabled={busy} onClick={onPreview}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
            <Eye aria-hidden="true" className="size-4" /> Generar vista previa
          </button>
        </div>
      </div>
    </form>
  );
}
