import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import axios from "axios";
import { Leave } from "@/src/types";

interface LeaveState {
  leaves: Leave[];
  loading: boolean;
  error: string | null;
}

const initialState: LeaveState = {
  leaves: [],
  loading: false,
  error: null,
};

export const fetchLeaves = createAsyncThunk(
  "leave/fetchLeaves",
  async (nip: string) => {
    const res = await axios.get(`/api/leave`, {
      params: { nip },
    });
    return res.data.data;
  }
);

export const submitLeave = createAsyncThunk(
  "leave/submitLeave",
  async (formData: FormData, { dispatch }) => {
    const nip = formData.get("NIP") as string;
    const leaveId = formData.get("LeaveID") as string | null;

    const config = {
      headers: { "Content-Type": "multipart/form-data" },
    };

    const res = leaveId
      ? await axios.put(`/api/leave`, formData, config)
      : await axios.post(`/api/leave`, formData, config);

    if (res.data.success) {
      dispatch(fetchLeaves(nip));
    }

    return res.data;
  }
);

const leaveSlice = createSlice({
  name: "leave",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchLeaves.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchLeaves.fulfilled, (state, action) => {
        state.loading = false;
        state.leaves = action.payload;
      })
      .addCase(fetchLeaves.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || "Gagal mengambil data cuti.";
      })
      .addCase(submitLeave.pending, (state) => {
        state.loading = true;
      })
      .addCase(submitLeave.fulfilled, (state) => {
        state.loading = false;
      })
      .addCase(submitLeave.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error.message || "Gagal mengirim pengajuan cuti.";
      });
  },
});

export default leaveSlice.reducer;
