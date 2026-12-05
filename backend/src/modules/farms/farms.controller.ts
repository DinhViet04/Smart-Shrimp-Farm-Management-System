import {
  Controller,
  Get,
  Post,
  Body,
  Put,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FarmsService } from './farms.service.js';
import { CreateFarmDto } from './dto/create-farm.dto.js';
import { UpdateFarmDto } from './dto/update-farm.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { TransferFarmOwnershipDto } from './dto/transfer-farm-ownership.dto.js';

@Controller('farms')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FarmsController {
  constructor(private readonly farmsService: FarmsService) {}

  private getUserId(req: any): string {
    return req.user.userId || req.user.sub || req.user.id;
  }

  @Get()
  @Roles('FARM_MANAGER', 'FARMER', 'ADMIN', 'TECHNICIAN')
  findAll(
    @Query('search') search: string,
    @Query('status') status: string,
    @Query('workspaceId') workspaceId: string,
    @Request() req: any,
  ) {
    return this.farmsService.findAll(
      search,
      status,
      this.getUserId(req),
      req.user.role,
      workspaceId,
    );
  }

  @Get('my')
  @Roles('FARM_MANAGER')
  findMyFarms(@Query('workspaceId') workspaceId: string, @Request() req: any) {
    return this.farmsService.findAllByManager(this.getUserId(req), workspaceId);
  }

  @Get(':id')
  @Roles('FARM_MANAGER', 'FARMER', 'ADMIN', 'TECHNICIAN')
  findOne(@Param('id') id: string, @Request() req: any) {
    return this.farmsService.findOne(id, this.getUserId(req), req.user.role);
  }

  @Post()
  @Roles('FARM_MANAGER')
  create(@Body() createFarmDto: CreateFarmDto, @Request() req: any) {
    // Không tin ownerId từ client: trang trại luôn thuộc manager đang tạo.
    return this.farmsService.create({
      ...createFarmDto,
      ownerId: this.getUserId(req),
    });
  }

  @Put(':id')
  @Roles('FARM_MANAGER')
  update(
    @Param('id') id: string,
    @Body() updateFarmDto: UpdateFarmDto,
    @Request() req: any,
  ) {
    return this.farmsService.update(
      id,
      updateFarmDto,
      this.getUserId(req),
      req.user.role,
    );
  }

  @Patch(':id/owner')
  @Roles('ADMIN', 'FARM_MANAGER')
  transferOwnership(
    @Param('id') id: string,
    @Body() dto: TransferFarmOwnershipDto,
    @Request() req: any,
  ) {
    return this.farmsService.transferOwnership(
      id,
      dto.newOwnerId,
      this.getUserId(req),
      req.user.role,
    );
  }

  @Delete(':id')
  @Roles('FARM_MANAGER')
  remove(@Param('id') id: string, @Request() req: any) {
    return this.farmsService.remove(id, this.getUserId(req), req.user.role);
  }

  @Get(':id/staff')
  @Roles('FARM_MANAGER', 'ADMIN')
  getStaff(@Param('id') id: string, @Request() req: any) {
    return this.farmsService.getStaff(id, this.getUserId(req), req.user.role);
  }

  @Get(':id/invitations')
  @Roles('FARM_MANAGER', 'ADMIN')
  getInvitations(@Param('id') id: string, @Request() req: any) {
    return this.farmsService.getInvitations(
      id,
      this.getUserId(req),
      req.user.role,
    );
  }

  @Delete(':id/invitations/:invitationId')
  @Roles('FARM_MANAGER')
  cancelInvitation(
    @Param('id') id: string,
    @Param('invitationId') invitationId: string,
    @Request() req: any,
  ) {
    return this.farmsService.cancelInvitation(
      id,
      invitationId,
      this.getUserId(req),
      req.user.role,
    );
  }

  @Post(':id/staff')
  @Roles('FARM_MANAGER')
  assignStaff(
    @Param('id') id: string,
    @Body('userId') userIdToAssign: string,
    @Request() req: any,
  ) {
    return this.farmsService.assignStaff(
      id,
      userIdToAssign,
      this.getUserId(req),
      req.user.role,
    );
  }

  @Delete(':id/staff/:userId')
  @Roles('FARM_MANAGER')
  unassignStaff(
    @Param('id') id: string,
    @Param('userId') userIdToUnassign: string,
    @Request() req: any,
  ) {
    return this.farmsService.unassignStaff(
      id,
      userIdToUnassign,
      this.getUserId(req),
      req.user.role,
    );
  }

  /**
   * POST /api/farms/:farmId/invite-by-email
   * Manager mời nhân sự bằng email (2 luồng: đã có TK / chưa có TK)
   */
  @Post(':farmId/invite-by-email')
  @Roles('FARM_MANAGER')
  @HttpCode(HttpStatus.OK)
  inviteByEmail(
    @Param('farmId') farmId: string,
    @Body('email') email: string,
    @Body('role') role: 'FARMER' | 'TECHNICIAN',
    @Request() req: any,
  ) {
    return this.farmsService.inviteStaffByEmail(
      farmId,
      email,
      role,
      this.getUserId(req),
      req.user.role,
    );
  }
}
