(.error | select(. != null) | "run error: \(.)"),
"targets: \(.targets | map(select((.status != "passed" and .status != "skipped") or .error != null)) | length) failed of \(.targets | length)",
(.targets[] | select((.status != "passed" and .status != "skipped") or .error != null)
  | "target \(.target.id): \(.status) \(.error // "")"),
(.targets[] as $target | $target.pages[]
  | select((.status != "passed" and .status != "skipped") or .error != null)
  | "target \($target.target.id) page \(.fileName): \(.status) \(.error // "")")
