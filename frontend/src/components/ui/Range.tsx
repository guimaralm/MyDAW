interface RangeProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  value: number
  min: number
  max: number
  vertical?: boolean
}

/** Native range input, drawn by .range in index.css: it only needs telling how full the track is. */
export function Range({ value, min, max, vertical, className = '', ...rest }: RangeProps) {
  const at = (value - min) / (max - min)
  return (
    <input
      type="range"
      value={value}
      min={min}
      max={max}
      className={`range ${vertical ? 'range-vertical' : ''} ${className}`}
      style={{ '--fill': `calc(6px + (100% - 12px) * ${at.toFixed(4)})` } as React.CSSProperties}
      {...rest}
    />
  )
}
