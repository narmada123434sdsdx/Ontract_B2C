import {createSlice} from "@reduxjs/toolkit";
import {clearSession} from "../../redux/authActions";
const initialState = {user: null, jobs: []};
const slice = createSlice({name: "contractor", initialState, reducers: {
    setUser: (state, action) => { state.user = action.payload; },
    setJobs: (state, action) => { state.jobs = action.payload; }
}, extraReducers: builder => builder.addCase(clearSession, () => initialState)
});
export const actions = slice.actions;
export default slice.reducer;
