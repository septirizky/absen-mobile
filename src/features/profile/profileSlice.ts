import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import axios from "axios";
import { User } from "@/src/types";

export const fetchProfile = createAsyncThunk(
  "profile/fetch",
  async (id: string) => {
    const res = await axios.get(`/api/profile?id=${id}`);
    return res.data;
  }
);

export const updateProfile = createAsyncThunk(
  "profile/update",
  async (data: Partial<User>) => {
    const res = await axios.put("/api/profile", data);
    return res.data.data;
  }
);

export const updatePassword = createAsyncThunk(
  "profile/updatePassword",
  async (
    data: {
      id: string;
      currentPassword: string;
      newPassword: string;
    },
    { rejectWithValue }
  ) => {
    try {
      const res = await axios.put("/api/profile/password", data);
      return res.data;
    } catch (error: any) {
      return rejectWithValue(
        error.response?.data?.error || "Gagal memperbarui password"
      );
    }
  }
);

export const updatePhoto = createAsyncThunk(
  "profile/photo",
  async ({ id, file }: { id: string; file: File }, { rejectWithValue }) => {
    const formData = new FormData();
    formData.append("id", id);
    formData.append("photo", file);

    const res = await fetch("/api/profile/photo", {
      method: "PUT",
      body: formData,
    });

    const data = await res.json();
    // Alasan penolakan dari server (format, ukuran, bentuk gambar) dibawa sebagai payload
    // supaya halaman bisa menampilkannya apa adanya, bukan "Upload foto gagal" saja.
    if (!res.ok) return rejectWithValue(data.message || "Upload gagal");

    return data.data;
  }
);

const profileSlice = createSlice({
  name: "profile",
  initialState: {
    data: null as User | null,
    loading: false,
    error: null as string | null,
  },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchProfile.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchProfile.fulfilled, (state, action) => {
        state.loading = false;
        state.data = action.payload;
      })
      .addCase(updateProfile.fulfilled, (state, action) => {
        state.data = action.payload;
      })
      .addCase(updatePassword.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updatePassword.fulfilled, (state) => {
        state.error = null;
      })
      .addCase(updatePhoto.fulfilled, (state, action) => {
        state.data = action.payload;
      });
  },
});

export default profileSlice.reducer;
