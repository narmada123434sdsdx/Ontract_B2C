import { createSlice } from "@reduxjs/toolkit";
import { clearSession } from "../../redux/authActions";

const initialState = {
  user: null,
  categories: [],
  services: [],
  banners: [],
  bookings: [],
};

const slice = createSlice({
  name: "customer",

  initialState,

  reducers: {
    setUser: (state, action) => {
      state.user = action.payload;
    },

    setCategories: (state, action) => {
      state.categories = action.payload;
    },

    setServices: (state, action) => {
      state.services = action.payload;
    },

    setBanners: (state, action) => {
      state.banners = action.payload;
    },

    setBookings: (state, action) => {
      state.bookings = action.payload;
    },
  },

  extraReducers: (builder) => {
    builder.addCase(clearSession, (state) => {
      state.user = null;
      state.bookings = [];
    });
  },
});

export const actions = slice.actions;

export default slice.reducer;