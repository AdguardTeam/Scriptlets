def failed($accepted):
  (.status as $status | ($accepted | index($status)) == null) or (.error != null);

(.error | select(. != null) | "run error: \(.)"),
"targets: \(.targets | map(select(failed($accepted))) | length) failed of \(.targets | length)",
(.targets[] | select(failed($accepted))
  | "target \(.target.id): \(.status) \(.error // "")"),
(.targets[] as $target | $target.pages[]
  | select(failed($accepted))
  | "target \($target.target.id) page \(.fileName): \(.status) \(.error // "")")
