import React from "react";
import { useSelector } from "react-redux";

import AdminCatalogManager from "../components/AdminCatalogManager";

export default function AdminCategories({ loading, error, reload }) {
  const rows = useSelector((state) => state.admin.rows);

  return (
    <AdminCatalogManager
      type="categories"
      rows={rows}
      loading={loading}
      error={error}
      reload={reload}
    />
  );
}
