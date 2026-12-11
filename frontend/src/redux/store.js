import {configureStore} from "@reduxjs/toolkit";
import customer from "../customer/redux/customerSlice";
import admin from "../admin/redux/adminSlice";
import contractor from "../contractor/redux/contractorSlice";
export const store = configureStore({reducer: {admin, customer, contractor}});
