import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { notifyHrLeave } from "@/src/lib/notify-hr";
import { STORAGE_FOLDERS, uploadPublicFile } from "@/src/lib/storage";
import { dbNow } from "@/src/lib/walltime";
import { isLeaveUnlocked, leaveUnlockDate } from "@/src/lib/leave-quota";
import { leaveDuration } from "@/src/lib/leave-days";

/**
 * Leave requests, now backed by hris-service's `leaves` table.
 *
 * The Mongo document embedded a full copy of the employee on every request; the
 * table just carries `nip` + `employee_id`, so HR always sees current details
 * instead of whatever was true on the day the request was filed.
 *
 * Attachments still go to object storage — only the resulting URL is stored.
 */

const LEAVE_TYPES = [
  "Annual",
  "Sick",
  "Unpaid",
  "Maternity",
  "Paternity",
  "Marriage",
  "ChildMarriage",
  "Bereavement",
] as const;

function toDate(value: string): Date {
  // Dates are calendar days (`@db.Date`); anchor at UTC midnight so no timezone
  // shift can move a leave day.
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}

type LeaveRow = {
  id: string;
  leave_type: string;
  start_date: Date;
  end_date: Date;
  duration: number;
  status: string;
  notes: string | null;
  attachment_url: string | null;
  created_at: Date | null;
  updated_at: Date | null;
};

/** Map to the document shape the leave page still reads. */
function mapLeave(l: LeaveRow) {
  return {
    id: l.id,
    _id: l.id,
    LeaveType: l.leave_type,
    StartDate: l.start_date.toISOString().slice(0, 10),
    EndDate: l.end_date.toISOString().slice(0, 10),
    Duration: l.duration,
    Status: l.status,
    Notes: l.notes,
    AttachmentURL: l.attachment_url,
    // The approver's rejection note has no column in `leaves`; the UI renders this
    // only when present.
    Reason: null as string | null,
    CreatedAt: l.created_at,
    UpdatedAt: l.updated_at,
  };
}

export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const leaves = await prisma.leaves.findMany({
    where: { nip: session.nip, deleted_at: null },
    orderBy: { created_at: "desc" },
  });

  return NextResponse.json({ success: true, data: leaves.map(mapLeave) });
}

export async function POST(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const form = await req.formData();
  const LeaveType = form.get("LeaveType")?.toString() ?? "";
  const StartDate = form.get("StartDate")?.toString() ?? "";
  const EndDate = form.get("EndDate")?.toString() ?? "";
  const Notes = form.get("Notes")?.toString() ?? null;
  const file = form.get("AttachmentURL") as File | null;

  if (!LeaveType || !StartDate || !EndDate) {
    return NextResponse.json(
      { success: false, message: "LeaveType, StartDate, EndDate wajib diisi" },
      { status: 400 },
    );
  }
  if (!LEAVE_TYPES.includes(LeaveType as (typeof LEAVE_TYPES)[number])) {
    return NextResponse.json({ success: false, message: "Jenis cuti tidak dikenal" }, { status: 400 });
  }
  if (toDate(EndDate) < toDate(StartDate)) {
    return NextResponse.json(
      { success: false, message: "Tanggal selesai tidak boleh sebelum tanggal mulai" },
      { status: 400 },
    );
  }

  const employee = await prisma.employees.findUnique({
    where: { id: session.id },
    select: { id: true, nip: true, company_code: true, join_date: true, employment_type: true },
  });
  if (!employee) {
    return NextResponse.json({ error: "Data karyawan tidak ditemukan" }, { status: 404 });
  }

  // "Cuti tahunan bisa digunakan setelah 1 tahun bekerja." Enforced here, not just
  // hidden in the UI — otherwise the rule is only a suggestion.
  if (LeaveType === "Annual" && !isLeaveUnlocked(employee.join_date)) {
    const unlock = leaveUnlockDate(employee.join_date);
    return NextResponse.json(
      {
        success: false,
        message: unlock
          ? `Cuti tahunan baru dapat digunakan setelah 1 tahun bekerja, mulai ${unlock.toISOString().slice(0, 10)}`
          : "Cuti tahunan baru dapat digunakan setelah 1 tahun bekerja",
      },
      { status: 403 },
    );
  }

  const attachmentUrl = file ? await uploadPublicFile(file, STORAGE_FOLDERS.leaveAttachment) : null;
  const now = dbNow();

  const created = await prisma.leaves.create({
    data: {
      id: randomUUID(),
      employee_id: employee.id,
      nip: employee.nip,
      company_code: employee.company_code,
      leave_type: LeaveType,
      start_date: toDate(StartDate),
      end_date: toDate(EndDate),
      // Days off inside the range (weekend for back office, L/OFF shifts) are not charged.
      duration: await leaveDuration(employee, LeaveType, StartDate, EndDate),
      status: "Pending",
      notes: Notes,
      attachment_url: attachmentUrl,
      source: "manual",
      created_at: now,
      updated_at: now,
    },
  });

  // Setelah tersimpan, bukan sebelum: HR tidak boleh diberi tahu soal pengajuan yang
  // ternyata gagal disimpan. Sengaja di-await agar error-nya tercatat di log server,
  // tapi notifyHrLeave sendiri tidak pernah melempar.
  await notifyHrLeave("HRIS_LEAVE_SUBMITTED", created);

  return NextResponse.json({ success: true, data: mapLeave(created) });
}

export async function PUT(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const form = await req.formData();
  const leaveId = form.get("LeaveID")?.toString();
  if (!leaveId) {
    return NextResponse.json({ success: false, message: "LeaveID is required" }, { status: 400 });
  }

  const existing = await prisma.leaves.findFirst({
    where: { id: leaveId, deleted_at: null },
    select: {
      id: true, nip: true, status: true, leave_type: true, start_date: true, end_date: true,
      employees: { select: { nip: true, employment_type: true } },
    },
  });
  if (!existing) {
    return NextResponse.json({ success: false, message: "Leave not found" }, { status: 404 });
  }
  // Ownership check: the Mongo route updated by id alone, so anyone could edit
  // another employee's request by guessing it.
  if (existing.nip !== session.nip) {
    return NextResponse.json({ success: false, message: "Bukan pengajuan Anda" }, { status: 403 });
  }
  // Editing an already-decided request would silently change what HR approved.
  if (existing.status !== "Pending") {
    return NextResponse.json(
      { success: false, message: "Pengajuan yang sudah diproses tidak bisa diubah" },
      { status: 409 },
    );
  }

  const LeaveType = form.get("LeaveType")?.toString();
  const StartDate = form.get("StartDate")?.toString();
  const EndDate = form.get("EndDate")?.toString();
  const Notes = form.get("Notes")?.toString();
  const file = form.get("AttachmentURL") as File | null;

  if (LeaveType && !LEAVE_TYPES.includes(LeaveType as (typeof LEAVE_TYPES)[number])) {
    return NextResponse.json({ success: false, message: "Jenis cuti tidak dikenal" }, { status: 400 });
  }

  const attachmentUrl = file ? await uploadPublicFile(file, STORAGE_FOLDERS.leaveAttachment) : undefined;

  // Recomputed whenever the dates OR the type change: switching Sick → Annual changes
  // whether the days off inside it count.
  const duration =
    LeaveType || StartDate || EndDate
      ? await leaveDuration(
          existing.employees ?? { nip: existing.nip, employment_type: null },
          LeaveType || existing.leave_type,
          StartDate || existing.start_date.toISOString().slice(0, 10),
          EndDate || existing.end_date.toISOString().slice(0, 10),
        )
      : undefined;

  const updated = await prisma.leaves.update({
    where: { id: leaveId },
    data: {
      ...(LeaveType && { leave_type: LeaveType }),
      ...(StartDate && { start_date: toDate(StartDate) }),
      ...(EndDate && { end_date: toDate(EndDate) }),
      ...(duration !== undefined && { duration }),
      ...(Notes !== undefined && { notes: Notes }),
      ...(attachmentUrl && { attachment_url: attachmentUrl }),
      updated_at: dbNow(),
    },
  });

  // Tanggal atau jenisnya bisa berubah setelah HR sempat melihatnya, jadi perubahan
  // pun diberitahukan — bukan hanya pengajuan baru.
  await notifyHrLeave("HRIS_LEAVE_UPDATED", updated);

  return NextResponse.json({ success: true, data: mapLeave(updated) });
}
