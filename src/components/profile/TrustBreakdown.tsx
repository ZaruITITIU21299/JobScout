import { Panel } from "@/components/ui/Panel";
import {
  TRUST_ACCOUNT_AGE_FULL_DAYS,
  TRUST_ACTIVITY_FULL_LOGINS,
  TRUST_ANOMALY_CAP,
  TRUST_CONTRIBUTION_FULL_JDS,
  TRUST_NEW_ACCOUNT_CAP,
  TRUST_NEW_ACCOUNT_DAYS,
  TRUST_WEIGHTS,
} from "@/lib/config";
import { formatTimestamp } from "@/lib/dates";
import type { OwnTrust } from "@/lib/profile/queries";

const ROWS: { key: keyof OwnTrust["components"]; label: string; hint: string }[] = [
  { key: "emailVerified", label: "Email verified", hint: "Confirm your email address." },
  { key: "profileCompletion", label: "Profile completion", hint: "Fill in the profile fields." },
  { key: "accountAge", label: "Account age", hint: `Full after ${TRUST_ACCOUNT_AGE_FULL_DAYS} days.` },
  { key: "flagAccuracy", label: "Report accuracy", hint: "Share of your reviewed reports that admins found correct." },
  { key: "activity", label: "Activity", hint: `Full after ${TRUST_ACTIVITY_FULL_LOGINS} sign-ins.` },
  { key: "contribution", label: "Contribution", hint: `Full after ${TRUST_CONTRIBUTION_FULL_JDS} saved jobs.` },
];

const CAP_TEXT = {
  new_account: `Accounts younger than ${TRUST_NEW_ACCOUNT_DAYS} days are capped at ${TRUST_NEW_ACCOUNT_CAP}.`,
  anomaly_watchlist: `Your account is temporarily capped at ${TRUST_ANOMALY_CAP} after unusual reporting activity. An admin reviews these cases.`,
} as const;

/** The user's own Trust Score with every component, so the score is explainable (FR-1.6). */
export function TrustBreakdown({ trust }: { trust: OwnTrust | null }) {
  return (
    <Panel label="TRUST.SCORE" title="Trust Score">
      {!trust ? (
        <p className="text-sm text-muted">Your Trust Score is calculated the next time you sign in or send a report.</p>
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          <p>
            <span className="font-mono text-3xl text-accent">{trust.score.toFixed(3)}</span>
            <span className="text-muted"> / 1.000</span>
          </p>
          <p className="text-muted">
            Your reports count with weight {(trust.score ** 2).toFixed(3)} (Trust Score squared).
          </p>
          <table className="w-full text-left">
            <caption className="sr-only">Trust Score components</caption>
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr>
                <th scope="col" className="pb-2 font-normal">Component</th>
                <th scope="col" className="pb-2 text-right font-normal">Value</th>
                <th scope="col" className="pb-2 text-right font-normal">Weight</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.key} className="border-t border-border align-top">
                  <th scope="row" className="py-2 font-normal">
                    {row.label}
                    <span className="block text-xs text-muted">{row.hint}</span>
                  </th>
                  <td className="py-2 text-right font-mono">{trust.components[row.key].toFixed(2)}</td>
                  <td className="py-2 text-right font-mono text-muted">{TRUST_WEIGHTS[row.key].toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {trust.caps.map((cap) => (
            <p key={cap} className="text-caution">
              <span aria-hidden="true">! </span>
              {CAP_TEXT[cap]}
            </p>
          ))}
          <p className="text-xs text-muted">
            Formula {trust.formulaVersion}, calculated {formatTimestamp(trust.computedAt)}.
          </p>
        </div>
      )}
    </Panel>
  );
}
