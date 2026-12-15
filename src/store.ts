import { configureStore } from "@reduxjs/toolkit";
import attendanceReducer from "./features/attendance/attendanceSlice";
import leaveReducer from "./features/leave/leaveSlice";
import profileReducer from "./features/profile/profileSlice";

export const store = configureStore({
  reducer: {
    attendance: attendanceReducer,
    leave: leaveReducer,
    profile: profileReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
