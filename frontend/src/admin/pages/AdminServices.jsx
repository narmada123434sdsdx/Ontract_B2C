import React from "react";
import { useSelector } from "react-redux";

import AdminCatalogManager from "../components/AdminCatalogManager";

export default function AdminServices({ loading, error, reload }) {
  const rows = useSelector((state) => state.admin.rows);

  const categories = useSelector((state) => state.admin.cats);

  return (
    <AdminCatalogManager
      type="services"
      rows={rows}
      categories={categories}
      loading={loading}
      error={error}
      reload={reload}
    />
  );
}
