import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SaActionMenu } from '../SuperAdmin.parts'

function buildGroups(overrides = {}) {
  const onReset = overrides.onReset || vi.fn()
  const onRevoke = overrides.onRevoke || vi.fn()
  const onDisable = overrides.onDisable || vi.fn()
  const onDelete = overrides.onDelete || vi.fn()
  const isSelf = Boolean(overrides.isSelf)

  return {
    onReset,
    onRevoke,
    onDisable,
    onDelete,
    groups: [
      [
        { id: 'reset', label: 'Reset Password', opensDialog: true, onSelect: onReset },
        { id: 'revoke', label: 'Revoke Sessions', tone: 'warn', onSelect: onRevoke },
      ],
      [
        {
          id: 'disable',
          label: 'Disable Account',
          tone: 'warn',
          disabled: isSelf,
          hint: isSelf ? 'You' : undefined,
          title: isSelf ? 'Cannot disable your own active account' : undefined,
          onSelect: onDisable,
        },
      ],
      [
        {
          id: 'delete',
          label: 'Delete Account',
          tone: 'danger',
          opensDialog: true,
          disabled: isSelf,
          hint: isSelf ? 'You' : undefined,
          title: isSelf ? 'Cannot delete your own account' : undefined,
          onSelect: onDelete,
        },
      ],
    ],
  }
}

describe('SaActionMenu', () => {
  it('renders accessible trigger and opens menu with grouped items', () => {
    const { groups } = buildGroups()
    render(
      <SaActionMenu
        triggerLabel="More actions for Jane Doe"
        headerTitle="Jane Doe"
        headerSubtitle="jane@gordoncollege.edu.ph"
        groups={groups}
      />,
    )

    const trigger = screen.getByRole('button', { name: 'More actions for Jane Doe' })
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menu')).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Reset Password' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Revoke Sessions' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Disable Account' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delete Account' })).toBeInTheDocument()
  })

  it('invokes item handler and closes menu after clicking an action', () => {
    const { groups, onRevoke } = buildGroups()
    render(
      <SaActionMenu
        triggerLabel="More actions for Jane Doe"
        groups={groups}
      />,
    )

    const trigger = screen.getByRole('button', { name: 'More actions for Jane Doe' })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Revoke Sessions' }))

    expect(onRevoke).toHaveBeenCalledTimes(1)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps self-protected actions disabled with hint and blocks activation', () => {
    const { groups, onDisable, onDelete } = buildGroups({ isSelf: true })
    render(
      <SaActionMenu
        triggerLabel="More actions for Admin Self"
        groups={groups}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Admin Self' }))

    const disableBtn = screen.getByRole('menuitem', { name: /Disable Account/ })
    const deleteBtn = screen.getByRole('menuitem', { name: /Delete Account/ })

    expect(disableBtn).toBeDisabled()
    expect(deleteBtn).toBeDisabled()
    expect(disableBtn).toHaveTextContent('You')
    expect(deleteBtn).toHaveTextContent('You')

    fireEvent.click(disableBtn)
    fireEvent.click(deleteBtn)
    expect(onDisable).not.toHaveBeenCalled()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('supports keyboard navigation (ArrowDown, End, Home, ArrowUp) and Escape focus restore', async () => {
    const { groups } = buildGroups()
    render(
      <SaActionMenu
        triggerLabel="More actions for Jane Doe"
        groups={groups}
      />,
    )

    const trigger = screen.getByRole('button', { name: 'More actions for Jane Doe' })
    trigger.focus()

    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    const resetBtn = screen.getByRole('menuitem', { name: 'Reset Password' })
    const revokeBtn = screen.getByRole('menuitem', { name: 'Revoke Sessions' })
    const deleteBtn = screen.getByRole('menuitem', { name: 'Delete Account' })
    const menu = screen.getByRole('menu')

    await waitFor(() => expect(resetBtn).toHaveFocus())

    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(revokeBtn).toHaveFocus()

    fireEvent.keyDown(menu, { key: 'End' })
    expect(deleteBtn).toHaveFocus()

    fireEvent.keyDown(menu, { key: 'Home' })
    expect(resetBtn).toHaveFocus()

    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    expect(deleteBtn).toHaveFocus()

    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
  })

  it('closes menu on Tab without trapping focus', () => {
    const { groups } = buildGroups()
    render(
      <SaActionMenu
        triggerLabel="More actions for Jane Doe"
        groups={groups}
      />,
    )

    const trigger = screen.getByRole('button', { name: 'More actions for Jane Doe' })
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  })
})
