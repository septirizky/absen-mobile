import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import axios from "axios";
import { Attendance, User } from "@/src/types";
import { localDateISO, periodOf } from "@/src/lib/walltime";

interface AttendanceState {
  user: User | null;
  todayAttendance: Attendance | null;
  history: Attendance[];
  selectedMonth: string;
  canCheckIn: boolean;
  canCheckOut: boolean;
  locationName: string | null;
  loading: boolean;
}

// Periode gaji berjalan (26→25), bukan bulan kalender: tanggal 26 ke atas sudah masuk
// periode bulan berikutnya, dan riwayat yang memakai bulan kalender membuat karyawan
// melihat rentang yang berbeda dari slip gajinya.
const defaultMonth = periodOf(localDateISO());

const initialState: AttendanceState = {
  user: null,
  todayAttendance: null,
  history: [],
  selectedMonth: defaultMonth,
  canCheckIn: false,
  canCheckOut: false,
  locationName: null,
  loading: false,
};

// Async thunk untuk absensi hari ini
export const fetchTodayAttendance = createAsyncThunk(
  "attendance/fetchToday",
  async (nip: number | string) => {
    const res = await axios.get(`/api/attendance/today`, {
      params: { nip },
    });
    return res.data.data;
  }
);

// Async thunk untuk history berdasarkan bulan
export const fetchAttendanceHistory = createAsyncThunk(
  "attendance/fetchHistory",
  async ({ nip, period }: { nip: number | string; period: string }) => {
    const res = await axios.get(`/api/history`, {
      params: { nip, period },
    });
    return res.data.data || [];
  }
);

const attendanceSlice = createSlice({
  name: "attendance",
  initialState,
  reducers: {
    setUser(state, action) {
      state.user = action.payload;
    },
    setTodayAttendance(state, action) {
      state.todayAttendance = action.payload;
    },
    setHistory(state, action) {
      state.history = action.payload;
    },
    setSelectedMonth(state, action) {
      state.selectedMonth = action.payload;
    },
    setCanCheckIn(state, action) {
      state.canCheckIn = action.payload;
    },
    setCanCheckOut(state, action) {
      state.canCheckOut = action.payload;
    },
    setLocationName(state, action) {
      state.locationName = action.payload;
    },
    setLoading(state, action) {
      state.loading = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchTodayAttendance.fulfilled, (state, action) => {
        state.todayAttendance = action.payload;
      })
      .addCase(fetchAttendanceHistory.fulfilled, (state, action) => {
        state.history = action.payload;
      });
  },
});

export const {
  setUser,
  setTodayAttendance,
  setHistory,
  setSelectedMonth,
  setCanCheckIn,
  setCanCheckOut,
  setLocationName,
  setLoading,
} = attendanceSlice.actions;

export default attendanceSlice.reducer;
