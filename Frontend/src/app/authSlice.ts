import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import type { RootState } from "./store";
import * as tokenStorage from "@/lib/tokenStorage";
import { getAxiosErrorMessage } from "@/lib/getAxiosErrorMessage";
import { api, rawPost } from "@/api/http";
import type { AuthUser, LoginResponse } from "@/api/types";

export interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  status: "idle" | "loading" | "authenticated";
  error: string | null;
  /** Resolving /api/v1/auth/me after restoring tokens */
  meLoading: boolean;
}

const initialState: AuthState = {
  accessToken: null,
  refreshToken: null,
  user: null,
  status: "idle",
  error: null,
  meLoading: false,
};

function loadInitialFromStorage(): Partial<AuthState> {
  const access = tokenStorage.getAccessToken();
  const refresh = tokenStorage.getRefreshToken();
  if (!access || !refresh) {
    return {};
  }
  return {
    accessToken: access,
    refreshToken: refresh,
    status: "idle",
  };
}

export const loginThunk = createAsyncThunk(
  "auth/login",
  async (payload: { email: string; password: string }, { rejectWithValue }) => {
    try {
      const { data } = await rawPost<LoginResponse>("/api/v1/auth/login", payload);
      tokenStorage.setTokens(data.accessToken, data.refreshToken);
      return data;
    } catch (e: unknown) {
      return rejectWithValue(getAxiosErrorMessage(e, "Login failed"));
    }
  }
);

export const fetchMeThunk = createAsyncThunk("auth/me", async (_, { rejectWithValue }) => {
  try {
    const { data } = await api.get<AuthUser>("/api/v1/auth/me");
    return data;
  } catch {
    return rejectWithValue("me");
  }
});

export const logoutThunk = createAsyncThunk("auth/logout", async () => {
  try {
    await api.post("/api/v1/auth/logout");
  } catch {
    /* still clear local session */
  }
  tokenStorage.clearTokens();
});

const authSlice = createSlice({
  name: "auth",
  initialState: { ...initialState, ...loadInitialFromStorage() } as AuthState,
  reducers: {
    setTokens: (
      state,
      action: { payload: { accessToken: string; refreshToken: string } }
    ) => {
      state.accessToken = action.payload.accessToken;
      state.refreshToken = action.payload.refreshToken;
      tokenStorage.setTokens(action.payload.accessToken, action.payload.refreshToken);
    },
    clearAuth: (state) => {
      state.accessToken = null;
      state.refreshToken = null;
      state.user = null;
      state.status = "idle";
      state.error = null;
      state.meLoading = false;
      tokenStorage.clearTokens();
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loginThunk.pending, (state) => {
        state.status = "loading";
        state.error = null;
      })
      .addCase(loginThunk.fulfilled, (state, action) => {
        state.accessToken = action.payload.accessToken;
        state.refreshToken = action.payload.refreshToken;
        state.user = action.payload.user;
        state.status = "authenticated";
        state.error = null;
        state.meLoading = false;
      })
      .addCase(loginThunk.rejected, (state, action) => {
        state.status = "idle";
        state.error = typeof action.payload === "string" ? action.payload : "Login failed";
      })
      .addCase(fetchMeThunk.pending, (state) => {
        state.meLoading = true;
      })
      .addCase(fetchMeThunk.fulfilled, (state, action) => {
        state.user = action.payload;
        state.status = "authenticated";
        state.meLoading = false;
      })
      .addCase(fetchMeThunk.rejected, (state) => {
        state.user = null;
        state.accessToken = null;
        state.refreshToken = null;
        state.status = "idle";
        state.meLoading = false;
        tokenStorage.clearTokens();
      })
      .addCase(logoutThunk.fulfilled, (state) => {
        state.accessToken = null;
        state.refreshToken = null;
        state.user = null;
        state.status = "idle";
        state.error = null;
      });
  },
});

export const { setTokens, clearAuth } = authSlice.actions;
export const authReducer = authSlice.reducer;

export const selectAuth = (s: RootState) => s.auth;
export const selectIsAdmin = (s: RootState) => s.auth.user?.role === "admin";
