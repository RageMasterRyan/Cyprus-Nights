// Who may use muse-import. GitHub signs a short-lived pass for every run of a workflow. index.ts checks the signature, who issued
// it, who it was made for and that it hasn't expired; this checks that it belongs to our own import: this repository (by number, so
// a copy of the repository doesn't pass and a new name doesn't matter), this workflow, on main or muse-data.
export const ISSUER = "https://token.actions.githubusercontent.com", AUDIENCE = "cyprus-nights-muse-import", REPO_ID = "1487756400";
const WORKFLOW = /^[^/]+\/[^/]+\/\.github\/workflows\/muse-import\.yml@refs\/heads\/(main|muse-data)$/;
export const passOk = (c) => !!c && String(c.repository_id) === REPO_ID && WORKFLOW.test(String(c.workflow_ref || ""))
  && ["push", "workflow_dispatch"].includes(String(c.event_name));
