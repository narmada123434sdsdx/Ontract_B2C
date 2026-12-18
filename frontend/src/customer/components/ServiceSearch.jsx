import React, { useId } from "react";

export default function ServiceSearch({
  value = "",
  onChange,
  onSearch,
  placeholder = "Search for home services",
}) {
  const inputId = useId();

  function handleSubmit(event) {
    event.preventDefault();
    onSearch?.(value.trim());
  }

  return (
    <form className="oc-service-search" role="search" onSubmit={handleSubmit}>
      <label htmlFor={inputId} className="oc-sr-only">
        Search home services
      </label>

      <svg
        className="oc-search-icon"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m16 16 4 4" />
      </svg>

      <input
        id={inputId}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        maxLength={150}
      />

      {value && (
        <button
          type="button"
          className="oc-search-clear"
          aria-label="Clear search"
          onClick={() => onChange("")}
        >
          ×
        </button>
      )}

      <button type="submit" className="oc-search-submit">
        Search
      </button>
    </form>
  );
}
