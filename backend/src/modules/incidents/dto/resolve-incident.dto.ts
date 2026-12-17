import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class ResolveIncidentDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty()
  @MaxLength(2000)
  treatment: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  result?: string;
}
