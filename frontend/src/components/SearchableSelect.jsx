import { useState, useRef, useEffect, useId, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Search, ChevronDown, Check, X } from 'lucide-react'

const normalizeText = (str) =>
    String(str ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()

/**
 * Apple Tahoe Liquid Glass SearchableSelect (Combobox + Viewport-aware Popover)
 * Supports flat options, grouped options (`opt.group`), optional avatars/subLabels,
 * diacritics-insensitive search, keyboard navigation, and dynamic `--tenant-accent`.
 */
export default function SearchableSelect({
    id,
    name,
    value,
    onChange,
    options = [],
    placeholder = 'Selectează...',
    searchPlaceholder = 'Caută...',
    className = '',
    triggerClassName = '',
    hideSearch = 'auto',
    disabled = false,
    required = false,
    allowClear = false,
    showEmptyOption = true,
    emptyLabel,
    autoWidth = false,
}) {
    const [isOpen, setIsOpen] = useState(false)
    const [search, setSearch] = useState('')
    const [activeIndex, setActiveIndex] = useState(-1)
    const [panelStyle, setPanelStyle] = useState({ top: 0, left: 0, width: 240, maxListHeight: 240 })

    const triggerRef = useRef(null)
    const panelRef = useRef(null)
    const searchInputRef = useRef(null)
    const listboxId = useId()

    const effectiveHideSearch = hideSearch === true || (hideSearch === 'auto' && options.length <= 5)

    const stringVal = value === null || value === undefined ? '' : String(value)

    const updatePosition = useCallback(() => {
        const trigger = triggerRef.current
        if (!trigger) return
        const rect = trigger.getBoundingClientRect()
        const vw = window.innerWidth
        const vh = window.innerHeight
        const margin = 12

        const minPanelWidth = effectiveHideSearch ? 180 : 240
        const width = Math.min(Math.max(rect.width, minPanelWidth), vw - margin * 2)
        const left = Math.max(margin, Math.min(rect.left, vw - width - margin))

        const spaceBelow = vh - rect.bottom - margin
        const spaceAbove = rect.top - margin
        const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow
        const availSpace = Math.max(140, openUpward ? spaceAbove : spaceBelow)
        const searchHeaderHeight = effectiveHideSearch ? 0 : 54
        const maxListHeight = Math.max(120, Math.min(260, availSpace - searchHeaderHeight - 16))

        setPanelStyle({
            left,
            width,
            maxListHeight,
            ...(openUpward
                ? { bottom: vh - rect.top + 6, top: 'auto' }
                : { top: rect.bottom + 6, bottom: 'auto' }),
        })
    }, [effectiveHideSearch])

    useEffect(() => {
        if (!isOpen) return
        updatePosition()
        const onReflow = () => requestAnimationFrame(updatePosition)
        window.addEventListener('resize', onReflow)
        window.addEventListener('scroll', onReflow, true)
        return () => {
            window.removeEventListener('resize', onReflow)
            window.removeEventListener('scroll', onReflow, true)
        }
    }, [isOpen, updatePosition])

    useEffect(() => {
        if (!isOpen) return
        const handleOutside = (event) => {
            const inTrigger = triggerRef.current?.contains(event.target)
            const inPanel = panelRef.current?.contains(event.target)
            if (!inTrigger && !inPanel) {
                setIsOpen(false)
                setSearch('')
            }
        }
        const handleEscape = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                event.stopImmediatePropagation()
                setIsOpen(false)
                setSearch('')
                triggerRef.current?.focus()
            }
        }
        document.addEventListener('mousedown', handleOutside)
        document.addEventListener('keydown', handleEscape, true)
        return () => {
            document.removeEventListener('mousedown', handleOutside)
            document.removeEventListener('keydown', handleEscape, true)
        }
    }, [isOpen])

    useEffect(() => {
        if (isOpen && !effectiveHideSearch) {
            const raf = requestAnimationFrame(() => searchInputRef.current?.focus())
            return () => cancelAnimationFrame(raf)
        }
    }, [isOpen, effectiveHideSearch])

    const filteredOptions = useMemo(() => {
        const q = normalizeText(search)
        if (!q) return options
        return options.filter((opt) => {
            const hay = `${opt.label ?? ''} ${opt.subLabel ?? ''} ${opt.group ?? ''}`
            return normalizeText(hay).includes(q)
        })
    }, [options, search])

    const selectableItems = useMemo(() => {
        const items = []
        if (showEmptyOption && !normalizeText(search)) {
            items.push({ value: '', label: emptyLabel || placeholder, isEmpty: true })
        }
        for (const opt of filteredOptions) {
            items.push(opt)
        }
        return items
    }, [filteredOptions, showEmptyOption, emptyLabel, placeholder, search])

    useEffect(() => {
        if (!isOpen) {
            setActiveIndex(-1)
            return
        }
        const selectedIdx = selectableItems.findIndex((o) => String(o.value) === stringVal)
        setActiveIndex(selectedIdx >= 0 ? selectedIdx : selectableItems.length > 0 ? 0 : -1)
    }, [isOpen, search, selectableItems.length])

    const selectedOption = useMemo(
        () => options.find((opt) => String(opt.value) === stringVal),
        [options, stringVal]
    )

    const selectOption = (nextVal) => {
        onChange(nextVal)
        setIsOpen(false)
        setSearch('')
        requestAnimationFrame(() => triggerRef.current?.focus())
    }

    const handleKeyDown = (e) => {
        if (e.nativeEvent?.isComposing) return
        if (!isOpen) {
            if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                if (!disabled) setIsOpen(true)
            }
            return
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActiveIndex((prev) => (selectableItems.length ? (prev + 1) % selectableItems.length : -1))
        } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActiveIndex((prev) =>
                selectableItems.length ? (prev - 1 + selectableItems.length) % selectableItems.length : -1
            )
        } else if (e.key === 'Enter' && activeIndex >= 0 && selectableItems[activeIndex]) {
            e.preventDefault()
            selectOption(selectableItems[activeIndex].value)
        }
    }

    const showClearBtn = allowClear && stringVal !== '' && !disabled

    // Group options seamlessly while preserving array order
    const groupedRows = useMemo(() => {
        const rows = []
        let lastGroup = null
        selectableItems.forEach((opt, idx) => {
            const grp = opt.group || null
            if (!opt.isEmpty && grp && grp !== lastGroup) {
                rows.push({ kind: 'group', label: grp, key: `grp-${grp}-${idx}` })
                lastGroup = grp
            } else if (!grp) {
                lastGroup = null
            }
            rows.push({ kind: 'option', opt, idx, key: opt.isEmpty ? '__empty__' : `${opt.value}-${idx}` })
        })
        return rows
    }, [selectableItems])

    return (
        <div className={`relative ${autoWidth ? 'w-auto shrink-0 max-w-full' : 'w-full min-w-0'} ${className}`}>
            {required && (
                <input
                    tabIndex={-1}
                    aria-hidden="true"
                    required
                    value={stringVal}
                    onChange={() => {}}
                    className="sr-only"
                    name={name}
                />
            )}

            <div className="relative flex items-center">
                <button
                    ref={triggerRef}
                    id={id}
                    type="button"
                    disabled={disabled}
                    aria-haspopup="listbox"
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? listboxId : undefined}
                    onKeyDown={handleKeyDown}
                    onClick={() => !disabled && setIsOpen((v) => !v)}
                    style={
                        isOpen
                            ? {
                                borderColor: 'var(--tenant-accent)',
                                boxShadow: '0 0 0 4px var(--tenant-accent-soft)',
                            }
                            : undefined
                    }
                    className={`${autoWidth ? 'w-auto max-w-full whitespace-nowrap' : 'w-full'} min-h-[40px] px-4 py-1.5 ${showClearBtn ? 'pr-14' : 'pr-9'} bg-white dark:bg-[#2c2c2e] text-slate-900 dark:text-white border border-black/[0.12] dark:border-white/[0.14] rounded-full text-sm text-left outline-none transition-all flex items-center justify-between gap-2 ${
                        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:border-black/[0.22] dark:hover:border-white/[0.24]'
                    } ${triggerClassName}`}
                >
                    <span className={`${autoWidth ? 'whitespace-nowrap' : 'truncate flex-1 min-w-0'} ${!selectedOption ? 'text-[var(--ui-label-tertiary)]' : 'font-medium'}`}>
                        {selectedOption
                            ? `${selectedOption.label}${selectedOption.subLabel ? ` (${selectedOption.subLabel})` : ''}`
                            : placeholder}
                    </span>
                </button>

                {showClearBtn && (
                    <button
                        type="button"
                        aria-label="Șterge selecția"
                        onClick={(e) => {
                            e.stopPropagation()
                            selectOption('')
                        }}
                        className="absolute right-8 w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors"
                    >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                )}

                <ChevronDown
                    aria-hidden="true"
                    className={`pointer-events-none absolute right-3 w-4 h-4 text-[var(--ui-label-tertiary)] transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}
                />
            </div>

            {isOpen &&
                createPortal(
                    <div
                        ref={panelRef}
                        onKeyDown={handleKeyDown}
                        style={{
                            position: 'fixed',
                            top: panelStyle.top,
                            bottom: panelStyle.bottom,
                            left: panelStyle.left,
                            width: panelStyle.width,
                            zIndex: 9999,
                        }}
                        className="ui-glass-popover !bg-white/95 dark:!bg-[#1c1c1e]/95 rounded-2xl overflow-hidden text-[var(--ui-label)] pb-1"
                    >
                        {!effectiveHideSearch && (
                            <div className="p-2 border-b border-[var(--ui-separator)]">
                                <search className="relative flex items-center">
                                    <Search className="w-3.5 h-3.5 text-[var(--ui-label-tertiary)] absolute left-3 pointer-events-none" aria-hidden="true" />
                                    <input
                                        ref={searchInputRef}
                                        type="text"
                                        role="searchbox"
                                        inputMode="search"
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                        placeholder={searchPlaceholder}
                                        aria-label={searchPlaceholder}
                                        autoCorrect="off"
                                        autoCapitalize="none"
                                        spellCheck={false}
                                        enterKeyHint="search"
                                        className="w-full h-9 pl-8 pr-8 bg-black/[0.045] dark:bg-white/[0.08] border border-transparent focus:border-[var(--tenant-accent)] focus:bg-white dark:focus:bg-[#1c1c1e] rounded-full text-base sm:text-[13px] text-[var(--ui-label)] placeholder:text-[var(--ui-label-tertiary)] outline-none transition-all"
                                    />
                                    {search && (
                                        <button
                                            type="button"
                                            aria-label="Resetează căutarea"
                                            onClick={() => {
                                                setSearch('')
                                                searchInputRef.current?.focus()
                                            }}
                                            className="absolute right-2 w-5 h-5 rounded-full flex items-center justify-center text-[var(--ui-label-tertiary)] hover:text-[var(--ui-label)] hover:bg-black/[0.08] dark:hover:bg-white/[0.12]"
                                        >
                                            <X className="w-3 h-3" aria-hidden="true" />
                                        </button>
                                    )}
                                </search>
                            </div>
                        )}

                        <div
                            id={listboxId}
                            role="listbox"
                            style={{ maxHeight: panelStyle.maxListHeight }}
                            className="overflow-y-auto overscroll-contain p-1.5 custom-scrollbar"
                        >
                            {selectableItems.length === 0 ? (
                                <div className="px-3 py-4 text-xs text-[var(--ui-label-tertiary)] text-center">
                                    Niciun rezultat găsit
                                </div>
                            ) : (
                                groupedRows.map((row) => {
                                    if (row.kind === 'group') {
                                        return (
                                            <div
                                                key={row.key}
                                                className="px-2.5 pt-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--ui-label-tertiary)] select-none"
                                            >
                                                {row.label}
                                            </div>
                                        )
                                    }

                                    const { opt, idx } = row
                                    const isSelected = String(opt.value) === stringVal
                                    const isHighlighted = idx === activeIndex

                                    return (
                                        <div
                                            key={row.key}
                                            role="option"
                                            aria-selected={isSelected}
                                            onMouseEnter={() => setActiveIndex(idx)}
                                            onClick={() => selectOption(opt.value)}
                                            style={
                                                isSelected
                                                    ? {
                                                        backgroundColor: 'var(--tenant-accent-soft)',
                                                        color: 'var(--tenant-accent-text)',
                                                    }
                                                    : undefined
                                            }
                                            className={`min-h-[38px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl text-[13px] cursor-pointer flex items-center gap-2.5 transition-colors ${
                                                isSelected
                                                    ? 'font-semibold'
                                                    : isHighlighted
                                                        ? 'bg-black/[0.06] dark:bg-white/[0.09] text-[var(--ui-label)]'
                                                        : 'text-[var(--ui-label)] hover:bg-black/[0.05] dark:hover:bg-white/[0.07]'
                                            }`}
                                        >
                                            {opt.avatar && (
                                                <img
                                                    src={
                                                        opt.avatar.startsWith('http')
                                                            ? opt.avatar
                                                            : `${import.meta.env.VITE_API_URL?.replace('/api', '') || ''}${opt.avatar}`
                                                    }
                                                    alt=""
                                                    className="w-6 h-6 rounded-full object-cover object-[center_20%] shrink-0 border border-black/10 dark:border-white/15"
                                                    onError={(e) => {
                                                        e.target.style.display = 'none'
                                                    }}
                                                />
                                            )}
                                            <span className="flex-1 min-w-0 truncate">
                                                {opt.label}
                                                {opt.subLabel && (
                                                    <span className="text-[11.5px] opacity-70 font-normal ml-1.5">
                                                        ({opt.subLabel})
                                                    </span>
                                                )}
                                            </span>
                                            {isSelected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                                        </div>
                                    )
                                })
                            )}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    )
}
