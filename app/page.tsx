"use client";

import { useEffect, useMemo, useState } from "react";
import Papa from "papaparse";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type RowRecord = Record<string, string>;
type SendResult = { email: string; status: "sent" | "failed"; error?: string };
type DraftState = {
  gmailUser: string;
  fromName: string;
  subject: string;
  template: string;
  rows: RowRecord[];
  headers: string[];
  fileName: string;
};

const STORAGE_KEY = "auto-email-draft-v1";

function fillTemplate(template: string, row: RowRecord) {
  return template.replace(/\{\{(.*?)\}\}/g, (_, key) => row[key.trim()] || "");
}

function templateToHtml(text: string) {
  const paragraphs = text.split(/\n\s*\n/);
  return paragraphs
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br />")}</p>`)
    .join("");
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type SendStatus =
  | { state: "idle" }
  | { state: "sending"; message: string }
  | { state: "success"; message: string }
  | { state: "error"; message: string };

function normalizeRow(row: Record<string, unknown>) {
  const normalized: RowRecord = {};
  Object.entries(row).forEach(([key, value]) => {
    normalized[key.trim()] = String(value ?? "").trim();
  });
  return normalized;
}

export default function HomePage() {
  const [gmailUser, setGmailUser] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [fromName, setFromName] = useState("");
  const [subject, setSubject] = useState("");
  const [template, setTemplate] = useState(
    "Hi {{firstName}},\n\nJust a quick hello from {{company}}.\n\nCheers,\n{{sender}}"
  );
  const [rows, setRows] = useState<RowRecord[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [status, setStatus] = useState<SendStatus>({ state: "idle" });
  const [progress, setProgress] = useState({ sent: 0, failed: 0, total: 0, current: "" });
  const [report, setReport] = useState<SendResult[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    try {
      const draft = JSON.parse(saved) as DraftState;
      setGmailUser(draft.gmailUser || "");
      setFromName(draft.fromName || "");
      setSubject(draft.subject || "");
      setTemplate(draft.template || "");
      setRows(Array.isArray(draft.rows) ? draft.rows : []);
      setHeaders(Array.isArray(draft.headers) ? draft.headers : []);
      setFileName(draft.fileName || "");
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    const draft: DraftState = {
      gmailUser,
      fromName,
      subject,
      template,
      rows,
      headers,
      fileName,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  }, [gmailUser, fromName, subject, template, rows, headers, fileName]);

  const emailField = useMemo(() => {
    if (!headers.length) return "";
    const match = headers.find((header) => header.toLowerCase() === "email");
    return match ?? headers[0] ?? "";
  }, [headers]);

  const exampleVars = useMemo(() => headers.slice(0, 6), [headers]);
  const previewHtml = useMemo(() => {
    if (!rows.length) return "";
    const personalized = fillTemplate(template, rows[0]);
    return templateToHtml(personalized);
  }, [rows, template]);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setStatus({ state: "idle" });
    setFileName(file.name);

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const data = results.data as Record<string, unknown>[];
        const normalized = data.map(normalizeRow).filter((row) => Object.keys(row).length > 0);
        setRows(normalized);
        setHeaders((results.meta.fields ?? []).map((field) => field.trim()));
      },
      error: (error) => {
        setStatus({ state: "error", message: error.message });
      },
    });
  }

  async function handleSend(event: React.FormEvent) {
    event.preventDefault();
    if (!gmailUser || !appPassword) {
      setStatus({ state: "error", message: "Add your Gmail address and app password." });
      return;
    }
    if (!rows.length) {
      setStatus({ state: "error", message: "Upload a CSV with at least one row." });
      return;
    }
    if (!emailField) {
      setStatus({ state: "error", message: "Your CSV needs a column named email." });
      return;
    }
    if (!subject.trim() || !template.trim()) {
      setStatus({ state: "error", message: "Subject and template are required." });
      return;
    }

    setStatus({ state: "sending", message: `Sending ${rows.length} emails...` });
    setProgress({ sent: 0, failed: 0, total: rows.length, current: "" });
    setReport([]);

    try {
      const results: SendResult[] = [];

      for (const row of rows) {
        const recipient = row[emailField];
        if (!recipient) {
          results.push({ email: "(missing)", status: "failed", error: "Missing email" });
          setProgress((prev) => ({
            ...prev,
            failed: prev.failed + 1,
            current: "(missing email)",
          }));
          continue;
        }

        setProgress((prev) => ({ ...prev, current: recipient }));

        const response = await fetch("/api/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            gmailUser,
            appPassword,
            fromName,
            subject,
            template,
            row,
            emailField,
          }),
        });

        const payload = await response.json();
        if (!response.ok || payload.status === "failed") {
          results.push({
            email: recipient,
            status: "failed",
            error: payload.error ?? "Send failed.",
          });
          setProgress((prev) => ({ ...prev, failed: prev.failed + 1 }));
        } else {
          results.push({ email: recipient, status: "sent" });
          setProgress((prev) => ({ ...prev, sent: prev.sent + 1 }));
        }

        setReport([...results]);
        await sleep(900);
      }

      const sentCount = results.filter((item) => item.status === "sent").length;
      const failedCount = results.length - sentCount;
      setStatus({
        state: failedCount ? "error" : "success",
        message: `Sent ${sentCount} emails. ${failedCount ? `${failedCount} failed.` : ""}`,
      });
    } catch (error) {
      setStatus({ state: "error", message: (error as Error).message });
    }
  }

  return (
    <main className="min-h-screen px-6 py-12 md:px-10">
      <div className="mx-auto max-w-5xl space-y-10 relative">
        <header className="space-y-3 text-center">
          <a
            href="https://github.com/Salomondiei08/auto-email.git"
            target="_blank"
            rel="noreferrer"
            className="absolute right-0 top-0 inline-flex items-center gap-2 rounded-full border border-border/60 px-3 py-1 text-[11px] uppercase tracking-[0.35em] text-muted-foreground transition hover:border-primary/60 hover:text-foreground"
            aria-label="Open GitHub repository"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="h-4 w-4 fill-current"
            >
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
            </svg>
            GitHub
          </a>
          <p className="text-sm uppercase tracking-[0.35em] text-muted-foreground">
            Gmail Bulk Sender
          </p>
          <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">
            Send personalized emails at scale
          </h1>
          <p className="mx-auto max-w-2xl text-base text-muted-foreground">
            Upload a CSV, write a template with {"{{variables}}"}, and send 50-100 Gmail messages
            using your app password. Nothing is stored.
          </p>
        </header>

        <form onSubmit={handleSend} className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
          <Card className="backdrop-blur">
            <CardHeader>
              <CardTitle>Sender settings</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="gmail">Gmail address</Label>
                <Input
                  id="gmail"
                  type="email"
                  placeholder="you@gmail.com"
                  value={gmailUser}
                  onChange={(event) => setGmailUser(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="appPassword">Gmail app password</Label>
                <Input
                  id="appPassword"
                  type="password"
                  placeholder="16-character app password"
                  value={appPassword}
                  onChange={(event) => setAppPassword(event.target.value)}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  App password is not stored. Re-enter it after reload.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="fromName">From name (optional)</Label>
                <Input
                  id="fromName"
                  placeholder="Your name or brand"
                  value={fromName}
                  onChange={(event) => setFromName(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="subject">Subject line</Label>
                <Input
                  id="subject"
                  placeholder="Subject with {{firstName}}"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  required
                />
              </div>
            </CardContent>
          </Card>

          <Card className="backdrop-blur">
            <CardHeader>
              <CardTitle>Template</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Textarea
                value={template}
                onChange={(event) => setTemplate(event.target.value)}
              />
              <div className="rounded-md border border-dashed border-border/80 bg-muted/40 p-3 text-xs text-muted-foreground">
                <p>
                  Use placeholders like <span className="text-foreground">{"{{firstName}}"}</span>.
                  We map them to your CSV header names.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2 backdrop-blur">
            <CardHeader>
              <CardTitle>CSV data</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
                <div className="space-y-2">
                  <Label htmlFor="csv">Upload CSV (must include an email column)</Label>
                  <Input id="csv" type="file" accept=".csv" onChange={handleFileChange} />
                  {fileName ? (
                    <p className="text-xs text-muted-foreground">Loaded {fileName}</p>
                  ) : null}
                </div>
                <div className="rounded-lg border border-border/60 bg-card/80 p-3 text-xs text-muted-foreground">
                  {rows.length ? (
                    <p>
                      {rows.length} rows detected · primary email column: {emailField || "-"}
                    </p>
                  ) : (
                    <p>Upload a CSV to preview variables.</p>
                  )}
                </div>
              </div>

              {headers.length ? (
                <div className="space-y-2">
                  <p className="text-sm font-medium">Detected variables</p>
                  <div className="flex flex-wrap gap-2">
                    {headers.map((header) => (
                      <span
                        key={header}
                        className="rounded-full border border-border/70 px-3 py-1 text-xs text-muted-foreground"
                      >
                        {`{{${header}}}`}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {exampleVars.length > 0 && rows.length > 0 ? (
                <div className="rounded-lg border border-border/70 bg-card/70 p-4 text-xs text-muted-foreground">
                  <p className="text-sm font-medium text-foreground">Preview</p>
                  <div
                    className="mt-2 text-sm leading-6 text-foreground/90"
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Gmail may throttle sends. We add a short delay between emails to keep it safe.
                </p>
                <Button type="submit" disabled={status.state === "sending"}>
                  {status.state === "sending" ? "Sending..." : "Send emails"}
                </Button>
              </div>

              {status.state !== "idle" ? (
                <div
                  className={`rounded-md border px-3 py-2 text-sm ${
                    status.state === "error"
                      ? "border-red-500/40 text-red-200"
                      : status.state === "success"
                        ? "border-emerald-500/40 text-emerald-200"
                        : "border-border/70 text-muted-foreground"
                  }`}
                >
                  {status.message}
                </div>
              ) : null}

              {status.state === "sending" ? (
                <div className="space-y-2 rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  <p>
                    Progress: {progress.sent + progress.failed}/{progress.total} · Current:{" "}
                    {progress.current || "Preparing..."}
                  </p>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-border/60">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{
                        width: progress.total
                          ? `${((progress.sent + progress.failed) / progress.total) * 100}%`
                          : "0%",
                      }}
                    />
                  </div>
                </div>
              ) : null}

              {report.length ? (
                <div className="rounded-lg border border-border/70 bg-card/70 p-4 text-xs text-muted-foreground">
                  <p className="text-sm font-medium text-foreground">Send report</p>
                  <div className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-2">
                    {report.map((item, index) => (
                      <div
                        key={`${item.email}-${index}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{item.email}</span>
                        <span
                          className={
                            item.status === "sent" ? "text-emerald-300" : "text-red-300"
                          }
                        >
                          {item.status === "sent" ? "sent" : "failed"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </form>

        <footer className="pt-6 text-center text-xs text-muted-foreground">
          Made with <span className="text-pink-400">💗</span> by{" "}
          <a
            href="https://github.com/Salomondiei08"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-foreground"
          >
            Salomon DIEI
          </a>
        </footer>
      </div>
    </main>
  );
}
