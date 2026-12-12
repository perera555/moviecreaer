import { Field } from "@/src/components/ui";

export type ProviderValues = {
  key: string;
  name: string;
  kind: string;
  website: string | null;
  docsUrl: string | null;
  termsUrl: string | null;
  status: string;
  commercialUse: string;
  dataRetention: string | null;
  pricingNotes: string | null;
  regions: string | null;
  notes: string | null;
};

const sel = "h-10 rounded-lg border border-border bg-surface px-3 text-sm";
const area = "rounded-lg border border-border bg-surface px-3 py-2 text-sm";

function Select({ label, name, value, options }: { label: string; name: string; value: string; options: [string, string][] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`p-${name}`} className="text-sm font-medium">
        {label}
      </label>
      <select id={`p-${name}`} name={name} defaultValue={value} className={sel}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

function Area({ label, name, value, rows = 3, max }: { label: string; name: string; value: string | null; rows?: number; max: number }) {
  return (
    <div className="flex flex-col gap-1.5 sm:col-span-2">
      <label htmlFor={`p-${name}`} className="text-sm font-medium">
        {label}
      </label>
      <textarea id={`p-${name}`} name={name} rows={rows} maxLength={max} defaultValue={value ?? ""} className={area} />
    </div>
  );
}

/** Shared provider fields for the create and edit forms. Facts must come from the provider's official docs. */
export function ProviderFields({ v }: { v: ProviderValues }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" name="name" defaultValue={v.name} required maxLength={80} />
      <Field label="Key (internal id)" name="key" defaultValue={v.key} required maxLength={40} hint="e.g. google-veo, runway. Lower-case, digits and dashes." />
      <Select label="Type" name="kind" value={v.kind} options={[["VIDEO", "Video"], ["IMAGE", "Image"], ["VOICE", "Voice"], ["MUSIC", "Music"], ["LLM", "Language model"]]} />
      <Select
        label="Status"
        name="status"
        value={v.status}
        options={[["NOT_INTEGRATED", "Not integrated"], ["TESTING", "Testing"], ["ACTIVE", "Active (needs a passing adapter test)"], ["DISABLED", "Disabled"]]}
      />
      <Field label="Website" name="website" type="url" defaultValue={v.website ?? ""} maxLength={300} />
      <Field label="API docs URL" name="docsUrl" type="url" defaultValue={v.docsUrl ?? ""} maxLength={300} />
      <Field label="Terms / licence URL" name="termsUrl" type="url" defaultValue={v.termsUrl ?? ""} maxLength={300} hint="Required before approval." />
      <Select
        label="Commercial use of outputs"
        name="commercialUse"
        value={v.commercialUse}
        options={[["UNKNOWN", "Unknown: not checked yet"], ["ALLOWED", "Allowed (confirmed in the terms)"], ["RESTRICTED", "Restricted"], ["PROHIBITED", "Prohibited"]]}
      />
      <Area label="Pricing notes (from the official pricing page)" name="pricingNotes" value={v.pricingNotes} max={2000} />
      <Area label="Data retention / training on customer data" name="dataRetention" value={v.dataRetention} max={1000} />
      <Field label="Regions / availability" name="regions" defaultValue={v.regions ?? ""} maxLength={500} />
      <Area label="Internal notes" name="notes" value={v.notes} max={4000} rows={2} />
      <label className="flex items-start gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="verified" className="mt-1" />
        <span className="text-muted">I checked these details against the provider&apos;s official documentation today (records the verification date).</span>
      </label>
    </div>
  );
}
