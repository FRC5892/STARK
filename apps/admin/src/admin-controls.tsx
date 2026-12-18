import { useId, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';
import Button, { type ButtonProps } from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import IconButton, { type IconButtonProps } from '@mui/material/IconButton';
import InputBase from '@mui/material/InputBase';
import NativeSelect from '@mui/material/NativeSelect';

type DraftBaseline = {'data-reload-value'?: string};
type FieldProps = {label:string; className?:string};
type TextFieldProps = FieldProps & DraftBaseline & InputHTMLAttributes<HTMLInputElement>;
type SelectFieldProps = FieldProps & DraftBaseline & SelectHTMLAttributes<HTMLSelectElement>;
type CheckboxProps = DraftBaseline & Pick<InputHTMLAttributes<HTMLInputElement>,'checked'|'disabled'|'onChange'> & {label:string};

export function AdminTextField({label,className,id,value,disabled,required,type,...inputProps}:TextFieldProps) {
  const generated=useId();
  const inputId=id??generated;
  return <div className={className?'admin-field '+className:'admin-field'}>
    <label htmlFor={inputId}>{label}</label>
    <InputBase fullWidth id={inputId} value={value} disabled={disabled} required={required} type={type} inputProps={inputProps} />
  </div>;
}

export function AdminSelectField({label,className,id,value,onChange,disabled,children,...inputProps}:SelectFieldProps) {
  const generated=useId();
  const selectId=id??generated;
  return <div className={className?'admin-field '+className:'admin-field'}>
    <label htmlFor={selectId}>{label}</label>
    <NativeSelect value={value} onChange={onChange} disabled={disabled} input={<InputBase fullWidth />}
      inputProps={{...inputProps,id:selectId}}>{children}</NativeSelect>
  </div>;
}

export function AdminCheckbox({label,checked,disabled,onChange,'data-reload-value':baseline}:CheckboxProps) {
  const input={'data-reload-value':baseline};
  return <label className="admin-checkbox">
    <Checkbox checked={checked} disabled={disabled} onChange={onChange} slotProps={{input}} disableRipple />
    {label}
  </label>;
}

export function AdminButton({className,type='button',...props}:Omit<ButtonProps,'variant'|'color'|'href'|'size'>) {
  return <Button {...props} type={type} variant="outlined" disableRipple disableElevation
    className={className?'admin-mui-button '+className:'admin-mui-button'} />;
}

export function AdminIconButton({className,...props}:IconButtonProps) {
  return <IconButton {...props} type="button" className={className?'stark-icon-button '+className:'stark-icon-button'} disableRipple />;
}

export function AdminActionLink({href,children}:{href:string;children:string}) {
  return <Button href={href} variant="contained" disableRipple disableElevation className="admin-mui-button stark-button stark-primary">{children}</Button>;
}
