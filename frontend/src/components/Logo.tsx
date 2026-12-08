import { useId } from 'react'

/** 목업의 한입 로고 (심볼 + 워드마크) */
export function Logo() {
  const maskId = useId()
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="claude-logo" width="100" height="34" viewBox="0 0 102 34" aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect width="32" height="32" fill="#fff" />
          <circle cx="26" cy="7" r="7" fill="#000" />
        </mask>
      </defs>
      <circle cx="16" cy="17" r="14" fill="#D4361F" mask={`url(#${maskId})`} />
      <circle cx="11" cy="16" r="2" fill="#FFC72C" />
      <g fill="#15171C" transform="translate(42 27) scale(0.028 -0.028)">
        <path d="M379 720V780H191V720H60V598H510V720ZM762 760H574V246H762V421H837V571H762ZM238 580Q162 580 116.0 539.0Q70 498 70 430Q70 362 116.0 321.0Q162 280 238 280H332Q408 280 454.0 321.0Q500 362 500 430Q500 498 454.0 539.0Q408 580 332 580ZM262 406Q251 406 244.0 413.0Q237 420 237 431Q237 442 244.0 449.0Q251 456 262 456H309Q320 456 327.0 449.0Q334 442 334 431Q334 420 327.0 413.0Q320 406 309 406ZM80 246V0L762 1V141H268V246Z" />
        <path transform="translate(837 0)" d="M762 762H574V346H762ZM60 565Q60 657 119.5 708.5Q179 760 285 760Q391 760 450.5 708.5Q510 657 510 565V535Q510 443 450.5 391.5Q391 340 285 340Q179 340 119.5 391.5Q60 443 60 535ZM250 525Q250 509 259.5 499.5Q269 490 285 490Q302 490 311.0 499.5Q320 509 320 525V575Q320 592 311.0 601.0Q302 610 285 610Q269 610 259.5 601.0Q250 592 250 575ZM762 0V315H575V278H270V315H82V0ZM575 158V120H270V158Z" />
      </g>
    </svg>
  )
}
