import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Don't redirect automatically - let components handle it
    }
    return Promise.reject(error);
  }
);

// Staff auth endpoints
export const staffLogin = (email, password) =>
  api.post('/auth/staff/login', { email, password });

export const staffLogout = () => api.post('/auth/logout');

export const getMe = () => api.get('/auth/me');

// Magic link endpoints
export const requestMagicLink = (email) => api.post('/auth/magic-link/request', { email });

export const consumeMagicLink = (token) => api.post('/auth/magic-link/consume', { token });

// Public booking endpoints
export const getAvailability = (professionalId, serviceId, date) =>
  api.get('/appointments/availability', { params: { professionalId, serviceId, date } });

export const getVehicleTypes = () => api.get('/vehicle-types');

export const createPublicBooking = (data) => api.post('/appointments/public', data);

// Staff booking endpoints
export const createStaffBooking = (data) => api.post('/appointments', data);

export const getAgenda = (params) => api.get('/appointments', { params });

export const getAppointment = (id) => api.get(`/appointments/${id}`);

export const appointmentAction = (id, data) => api.post(`/appointments/${id}/actions`, data);

// Token endpoints
export const previewToken = (token) => api.post('/appointments/token/preview', { token });

// Services
export const getServices = () => api.get('/services');

export const createService = (data) => api.post('/services', data);

export const updateService = (id, data) => api.patch(`/services/${id}`, data);

export const deleteService = (id) => api.delete(`/services/${id}`);

// Professionals
export const getProfessionals = () => api.get('/professionals');

export const createProfessional = (data) => api.post('/professionals', data);

export const updateProfessional = (id, data) => api.patch(`/professionals/${id}`, data);

export const deleteProfessional = (id) => api.delete(`/professionals/${id}`);

// Weekly availability
export const getWeeklyAvailability = (professionalId) =>
  api.get('/professionals/availability', { params: { professionalId } });

export const setWeeklyAvailability = (professionalId, data) =>
  api.post('/professionals/availability', { professionalId, ...data });

// Business settings
export const getBusinessSettings = () => api.get('/business-settings');

export const updateBusinessSettings = (data) => api.patch('/business-settings', data);

// Holidays
export const getHolidays = () => api.get('/holidays');

export const createHoliday = (data) => api.post('/holidays', data);

export const deleteHoliday = (id) => api.delete(`/holidays/${id}`);

// Time blocks
export const getTimeBlocks = (professionalId, from, to) =>
  api.get('/time-blocks', { params: { professionalId, from, to } });

export const createTimeBlock = (data) => api.post('/time-blocks', data);

export const deleteTimeBlock = (id) => api.delete(`/time-blocks/${id}`);

// Staff users (admin only)
export const getStaffUsers = () => api.get('/staff/users');

export const createStaffUser = (data) => api.post('/staff/users', data);

export const updateStaffUser = (id, data) => api.patch(`/staff/users/${id}`, data);

export const deleteStaffUser = (id) => api.delete(`/staff/users/${id}`);