export function Grip() {
  return (
    <svg viewBox="0 0 16 20" aria-hidden="true">
      {[5, 11].flatMap((x) => [4, 10, 16].map((y) => <circle key={x + ':' + y} cx={x} cy={y} r="1.25" />))}
    </svg>
  );
}
