import { NextResponse } from "next/server";
import nodemailer from "nodemailer";

const SEND_DELAY_MS = 900;

export const runtime = "nodejs";

function applyTemplate(template: string, row: Record<string, string>) {
  return template.replace(/\{\{(.*?)\}\}/g, (_, key) => {
    const normalizedKey = String(key).trim();
    return row[normalizedKey] ?? "";
  });
}

function templateToHtml(text: string) {
  const paragraphs = text.split(/\n\s*\n/);
  return paragraphs
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br />")}</p>`)
    .join("");
}

function stripHtml(text: string) {
  return text.replace(/<[^>]*>/g, "");
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendOneEmail({
  transporter,
  gmailUser,
  fromName,
  subject,
  template,
  row,
  emailField,
}: {
  transporter: nodemailer.Transporter;
  gmailUser: string;
  fromName?: string;
  subject: string;
  template: string;
  row: Record<string, string>;
  emailField: string;
}) {
  const recipient = row[emailField];
  if (!recipient) {
    return { status: "failed" as const, email: "", error: "Missing email" };
  }

  const personalizedSubject = applyTemplate(subject, row);
  const rawBody = applyTemplate(template, row);
  const textBody = stripHtml(rawBody);
  const htmlBody = templateToHtml(rawBody);

  try {
    await transporter.sendMail({
      from: fromName ? `${fromName} <${gmailUser}>` : gmailUser,
      to: recipient,
      subject: personalizedSubject,
      text: textBody,
      html: htmlBody,
    });
    return { status: "sent" as const, email: recipient };
  } catch (error) {
    return { status: "failed" as const, email: recipient, error: (error as Error).message };
  }
}

export async function POST(request: Request) {
  try {
    const payload = await request.json();
    const {
      gmailUser,
      appPassword,
      fromName,
      subject,
      template,
      rows,
      row,
      emailField,
    } = payload;

    if (!gmailUser || !appPassword || !subject || !template || !emailField) {
      return NextResponse.json(
        { error: "Missing required fields." },
        { status: 400 }
      );
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: gmailUser,
        pass: appPassword,
      },
    });

    if (row) {
      const result = await sendOneEmail({
        transporter,
        gmailUser,
        fromName,
        subject,
        template,
        row,
        emailField,
      });
      return NextResponse.json(result, { status: result.status === "sent" ? 200 : 500 });
    }

    if (!rows?.length) {
      return NextResponse.json(
        { error: "Missing email rows." },
        { status: 400 }
      );
    }

    let sent = 0;
    let failed = 0;
    const report: Array<{ email: string; status: "sent" | "failed"; error?: string }> = [];

    for (const row of rows as Record<string, string>[]) {
      const result = await sendOneEmail({
        transporter,
        gmailUser,
        fromName,
        subject,
        template,
        row,
        emailField,
      });
      report.push(result);
      if (result.status === "sent") sent += 1;
      if (result.status === "failed") failed += 1;

      await sleep(SEND_DELAY_MS);
    }

    return NextResponse.json({ sent, failed, report });
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message ?? "Server error." },
      { status: 500 }
    );
  }
}
