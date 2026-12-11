import {createSlice} from "@reduxjs/toolkit";
import {clearSession} from "../../redux/authActions";
const initialState = {user: null, stats: {}, rows: [], cats: [], contractors: []};
const slice = createSlice({name: "admin", initialState, reducers: {
    setUser: (state, action) => { state.user = action.payload; },
    setStats: (state, action) => { state.stats = action.payload; },
    setRows: (state, action) => { state.rows = action.payload; },
    setCats: (state, action) => { state.cats = action.payload; },
    setContractors: (state, action) => { state.contractors = action.payload; }
}, extraReducers: builder => builder.addCase(clearSession, () => initialState)
});
export const actions = slice.actions;
export default slice.reducer;
