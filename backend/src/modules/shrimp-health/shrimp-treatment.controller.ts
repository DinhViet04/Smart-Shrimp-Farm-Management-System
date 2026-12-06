import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { ShrimpTreatmentService } from './shrimp-treatment.service.js';
import {
  CompleteTreatmentDto,
  CreateTreatmentStepDto,
  GetTreatmentCasesDto,
  ReopenTreatmentDto,
} from './dto/shrimp-treatment.dto.js';

/** Ca điều trị sức khỏe tôm nhiều đợt (không liên quan tới /incidents) */
@Controller('shrimp-health/treatments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ShrimpTreatmentController {
  constructor(private readonly treatmentService: ShrimpTreatmentService) {}

  @Get()
  @Roles('FARMER', 'TECHNICIAN', 'FARM_MANAGER', 'ADMIN')
  findAll(@Request() req: any, @Query() query: GetTreatmentCasesDto) {
    return this.treatmentService.findAll(req.user, query);
  }

  @Get(':id')
  @Roles('FARMER', 'TECHNICIAN', 'FARM_MANAGER', 'ADMIN')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.treatmentService.findOne(req.user, id);
  }

  @Post(':id/steps')
  @Roles('TECHNICIAN', 'FARM_MANAGER')
  @HttpCode(HttpStatus.CREATED)
  addStep(
    @Request() req: any,
    @Param('id') id: string,
    @Body() dto: CreateTreatmentStepDto,
  ) {
    return this.treatmentService.addStep(req.user, id, dto);
  }

  @Patch(':id/complete')
  @Roles('TECHNICIAN', 'FARM_MANAGER')
  complete(
    @Request() req: any,
    @Param('id') id: string,
    @Body() dto: CompleteTreatmentDto,
  ) {
    return this.treatmentService.complete(req.user, id, dto);
  }

  @Patch(':id/reopen')
  @Roles('TECHNICIAN', 'FARM_MANAGER')
  reopen(
    @Request() req: any,
    @Param('id') id: string,
    @Body() dto: ReopenTreatmentDto,
  ) {
    return this.treatmentService.reopen(req.user, id, dto);
  }
}
