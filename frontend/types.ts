
export enum UserRole {
  TEACHER = 'TEACHER',
  ADMIN = 'ADMIN',
}

export type ViewState =
  | 'LOGIN'
  | 'CLASS_SELECT'
  | 'CLASS_INFO'
  /** A class's landing page (components/home/TeacherHome.tsx). */
  | 'HOME'
  /** The Check-ins tab: the class's check-ins and "New check-in". */
  | 'CHECKINS'
  /** One check-in's page (components/AssignmentView.tsx). */
  | 'ASSIGNMENT_VIEW'
  /** "New check-in" in 3 steps (components/checkin/NewCheckinStepper.tsx) */
  | 'CHECKIN_NEW'
  | 'GRADES'
  | 'METRICS'
  | 'ADMIN_CLASS_SELECT'
  | 'ADMIN_CLASS_DETAIL'
  | 'ADMIN_GLOBAL_METRICS'
  | 'ADMIN_ADD_TEACHER'
  /** Agent panels; the list lives in components/agents/registry.tsx */
  | `AGENT_${string}`;

/** Class/course from API (teacher's taught classes) */
export interface ClassSummary {
  class_id: number;
  class_code?: string;
  class_name: string;
  period: string | null;
  semester: string | null;
  room_number: string | null;
  subject_code: string;
  subject_description?: string | null;
  teacher_first_name?: string;
  teacher_last_name?: string;
}

export interface Student {
  id: string | number;
  name: string;
  course?: string;
  period?: string;
  avatar?: string;
  email?: string;
  currentGPA?: number;
  assignments?: any[];
}

export interface UserSession {
  role: UserRole;
  userId?: number;
  userName?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  /** Bearer token for /api/admin/* (role ADMIN only) */
  adminToken?: string;
  /** Bearer token for teacher-only APIs. */
  teacherToken?: string;
}

export interface Assignment {
  id: string;
  title: string;
  description?: string;
  type: 'Homework' | 'Quiz' | 'Exam' | 'Project' | 'Lab' | string;
  dueDate: string;
  dueDateRaw?: string | null;
  score?: string;
  content?: string;
  aiInstructions?: string;
  maxPoints?: number;
  allowedSubmissions?: number;
  attemptScoringPolicy?: 'latest' | 'highest' | 'average';
  materials?: string[];
  assignmentLink?: string;
  /** Flipped classroom: 'checkin' = unit check-in (games + check-in), the only kind now. */
  mode?: 'checkin' | 'graded' | string;
  unit?: string | null;
  /** YYYY-MM-DD of the lesson a check-in prepares for */
  lessonDate?: string | null;
}
