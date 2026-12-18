import React, { useEffect, useId, useState } from "react";

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function CatalogImageUpload({
  existingImage = null,
  file = null,
  onChange,
  disabled = false,
}) {
  const inputId = useId();

  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }

    const url = URL.createObjectURL(file);

    setPreview(url);

    return () => URL.revokeObjectURL(url);
  }, [file]);

  function handleFile(event) {
    const selectedFile = event.target.files?.[0];

    event.target.value = "";

    if (!selectedFile) return;

    setError("");

    if (!ALLOWED_TYPES.includes(selectedFile.type)) {
      setError("Please select a JPEG, PNG or WebP image.");
      return;
    }

    if (selectedFile.size > MAX_IMAGE_SIZE) {
      setError("Image size must not exceed 5 MB.");
      return;
    }

    if (selectedFile.size === 0) {
      setError("The selected image is empty.");
      return;
    }

    onChange(selectedFile);
  }

  const imageUrl = preview || existingImage;

  return (
    <div className="adc-upload">
      <div className="adc-upload-preview">
        {imageUrl ? (
          <img src={imageUrl} alt="Catalog preview" />
        ) : (
          <div className="adc-upload-placeholder">
            <svg
              width="36"
              height="36"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="m21 15-5-5L5 21" />
            </svg>

            <strong>No photograph selected</strong>
            <span>Upload a professional catalog photograph.</span>
          </div>
        )}
      </div>

      <div className="adc-upload-actions">
        <label
          htmlFor={inputId}
          className="adc-upload-button"
          aria-disabled={disabled}
        >
          {imageUrl ? "Replace photograph" : "Choose photograph"}
        </label>

        <input
          id={inputId}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFile}
          disabled={disabled}
          className="adc-file-input"
        />

        {file && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onChange(null);
              setError("");
            }}
          >
            Cancel selection
          </button>
        )}
      </div>

      <small>JPEG, PNG or WebP. Maximum 5 MB.</small>

      {file && (
        <small>
          {file.name} — {(file.size / 1024).toFixed(1)} KB
        </small>
      )}

      {error && (
        <div className="adc-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
