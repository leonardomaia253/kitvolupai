try {
  document.documentElement.classList.add("workspace-auth-pending");
} catch { /* Storage can be disabled; no organization-scoped cache is selected. */ }
