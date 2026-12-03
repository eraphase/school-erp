import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './api';

export const usePayrollAccess = () => {
  const [state, setState] = useState({
    isLoading: true,
    error: '',
    canManageTeachers: false,
    canManageEmployees: false,
  });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, isLoading: true, error: '' }));
    apiFetch('/era-school/modules')
      .then((payload) => {
        const purchased = new Set(
          (payload.modules || [])
            .filter((module) => module.isPurchased)
            .map((module) => module.id)
        );
        const unrestricted = !payload.membershipRequired;
        if (active) {
          setState({
            isLoading: false,
            error: '',
            canManageTeachers: unrestricted || purchased.has('faculty-desk'),
            canManageEmployees: unrestricted || purchased.has('employee-desk'),
          });
        }
      })
      .catch((error) => {
        if (active) {
          setState({
            isLoading: false,
            error: error.message || 'Payroll package access could not be checked.',
            canManageTeachers: false,
            canManageEmployees: false,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [retry]);

  const reload = useCallback(() => setRetry((value) => value + 1), []);
  return { ...state, reload, canManageClerks: true };
};
