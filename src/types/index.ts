export interface User {
  _id: string | undefined;
  id: string;
  FullName: string;
  // Postgres stores NIP/KK/NIK as text — they are identifiers with leading zeros,
  // not quantities. The Mongo documents typed them as numbers, which silently
  // dropped those zeros.
  NIP: string;
  KK: string | null;
  NIK: string | null;
  Email: string;
  PhoneNumber: string;
  Photo: string;
  Gender: string;
  Religion: string;
  MaritalStatus: string;
  Birthplace: string;
  Birthdate: string;
  Education: string;
  Address: string;
  JoinDate: string;
  EmploymentStatus: string;
  EmploymentType: string;
  CompanyCode: string;
  CompanyName: string;
  DepartmentCode: string;
  DepartmentName: string;
  DivisionCode: string;
  DivisionName: string;
  PositionCode: string;
  PositionName?: string;
  LevelName: string;
  Status: string;
  /**
   * Annual leave entitlement for the current year, derived server-side from the
   * HR rules (employment type + prorate by join month) — see lib/leave-quota.
   * Null only when the employee has no join date.
   */
  TotalLeave: number | null;
  /** Approved Annual leave days taken this calendar year. */
  LeaveUsed: number;
  /** TotalLeave − LeaveUsed, floored at 0. Null when the entitlement is unknown. */
  LeaveRemaining: number | null;
  /** false until the first work anniversary — the allowance exists but is locked. */
  LeaveUnlocked: boolean;
  /** ISO date the allowance becomes usable (join date + 1 year). */
  LeaveUnlockDate: string | null;
  MobileAttendance: boolean;
  BPJS: {
    BPJSKesehatan: number;
    BPJSKesehatanAmount: number;
    BPJSKetenagakerjaan: number;
    BPJSKetenagakerjaanAmount: number;
  };
  Bank: {
    BankName: string;
    BankAccountNumber: number;
    AccountHolder: string;
  };
  SalaryComponent: {
    BasicSalary: number;
    AttendanceAllowance: number;
    PositionAllowance: number;
    TransportationAllowance: number;
  };
}

export interface Attendance {
  DateIn: string;
  DateOut?: string | null;
  CheckInTime?: string | null;
  CheckOutTime?: string | null;
  CheckInLocation?: string | null;
  CheckOutLocation?: string | null;
  TotalWorkHour?: string | null;
  Status: string | null;
  /**
   * true = derived from raw taps in `checkinout` and still waiting for a shift
   * before hris-service can compute the hours. The tap is recorded either way.
   */
  Pending?: boolean;
  /**
   * true = the check-out shown came from the raw taps because the computed row does not
   * carry it yet. The day IS computed; only the daily recalculation is outstanding, so
   * the hours stay blank for a moment while the check-out itself is real.
   */
  CheckOutPending?: boolean;
  /** /api/attendance/today: ini hari SEBELUMNYA yang masih terbuka, bukan hari ini. */
  previousOpen?: boolean;
}

export type LeaveType =
  | "Annual"
  | "Sick"
  | "Unpaid"
  | "Maternity"
  | "Paternity"
  | "Marriage"
  | "ChildMarriage"
  | "Bereavement"
  | "SickNoCertificate";

export interface EmployeeEmbed {
  _id: string;
  EmployeeID: string;
  FullName?: string;
  NIP?: number;
  KK?: number;
  NIK?: number;
  Email?: string;
  PhoneNumber?: string;
  Gender?: string;
  Religion?: string;
  MaritalStatus?: string;
  Birthplace?: string;
  Birthdate?: string;
  Education?: string;
  Address?: string;
  JoinDate?: string;
  EmploymentStatus?: string;
  EmploymentType?: string;
  CompanyCode?: string;
  CompanyName?: string;
  DepartmentCode?: string;
  DepartmentName?: string;
  DivisionCode?: string;
  DivisionName?: string;
  PositionCode?: string;
  PositionName?: string;
  LevelName?: string;
  TotalLeave?: number;
}

export interface Leave {
  _id: string;
  Employee: EmployeeEmbed;
  StartDate: string;
  EndDate: string;
  Duration?: number;
  LeaveType: LeaveType;
  Status: "Pending" | "Approved" | "Rejected";
  Notes?: string;
  Reason?: string;
  AttachmentURL?: string | null;
  CreatedAt?: string;
  UpdatedAt?: string;
}
